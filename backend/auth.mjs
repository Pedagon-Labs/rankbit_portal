import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { clerkClient, clerkMiddleware, getAuth } from "@clerk/express";
import { HttpError } from "./attempts.mjs";

const derive = promisify(scrypt);
const options = { N: 65536, r: 8, p: 1, maxmem: 80 * 1024 * 1024 };
const offlineSalt = randomBytes(32).toString("hex");
const linkRequired = () => new HttpError(
  409, "Link your existing Rankbit account to continue.", "LEGACY_ACCOUNT_LINK_REQUIRED",
);

export const publicUser = ({ _id, email, name, target, practiceTimer }) => ({
  id: _id, email, name, target, practiceTimer,
});

export function clerkAuthentication(allowedOrigins) {
  const authenticate = clerkMiddleware({ authorizedParties: allowedOrigins });
  return {
    authenticate(req, res, next) {
      if (!/^Bearer \S+$/i.test(req.get("authorization") ?? ""))
        throw new HttpError(401, "Sign in to continue.");
      return authenticate(req, res, next);
    },
    userId(req) {
      const auth = getAuth(req, { acceptsToken: "session_token" });
      return auth.isAuthenticated && allowedOrigins.includes(auth.sessionClaims?.azp)
        ? auth.userId : undefined;
    },
    getUser: (id) => clerkClient.users.getUser(id),
  };
}

export function accountService(db, auth) {
  const users = db.collection("users");
  const mapped = (clerkUserId) => users.findOne(
    { clerkUserId }, { projection: { password: 0 } },
  );

  async function verifiedIdentity(id) {
    const clerk = await auth.getUser(id);
    const primary = clerk.emailAddresses.find((email) => email.id === clerk.primaryEmailAddressId);
    if (primary?.verification?.status !== "verified")
      throw new HttpError(403, "Verify your primary email in Clerk to continue.", "EMAIL_UNVERIFIED");
    return {
      email: primary.emailAddress.trim().toLowerCase(),
      name: [clerk.firstName, clerk.lastName].filter(Boolean).join(" ").trim().slice(0, 80) || "Student",
    };
  }

  return {
    mapped,
    async provision(clerkUserId) {
      const identity = await verifiedIdentity(clerkUserId);
      const user = {
        _id: randomUUID(), clerkUserId, ...identity, target: "January session",
        practiceTimer: false, bookmarks: [], created: new Date(), onboardingRequired: true,
      };
      try {
        await users.insertOne(user);
        return user;
      } catch (error) {
        if (error.code !== 11000) throw error;
        const existing = await mapped(clerkUserId);
        if (existing) return existing;
        const collision = await users.findOne({ email: identity.email }, { projection: { clerkUserId: 1 } });
        if (collision && !collision.clerkUserId) throw linkRequired();
        throw new HttpError(409, "This email is already bound to a Rankbit account.", "ACCOUNT_ALREADY_LINKED");
      }
    },
    async link(clerkUserId, password) {
      if (await mapped(clerkUserId)) return;
      const { email } = await verifiedIdentity(clerkUserId);
      const legacy = await users.findOne(
        { email, clerkUserId: { $exists: false } },
        { projection: { password: 1 } },
      );
      const record = legacy?.password;
      const validRecord = /^[a-f0-9]{64}$/.test(record?.salt ?? "") &&
        /^[a-f0-9]{128}$/.test(record?.hash ?? "");
      const expected = validRecord ? Buffer.from(record.hash, "hex") : Buffer.alloc(64);
      const actual = await derive(password, validRecord ? record.salt : offlineSalt, 64, options);
      if (!timingSafeEqual(expected, actual) || !validRecord)
        throw new HttpError(403, "Could not verify ownership of the legacy Rankbit account.");
      try {
        const result = await users.updateOne(
          { _id: legacy._id, clerkUserId: { $exists: false }, "password.hash": record.hash, "password.salt": record.salt },
          { $set: { clerkUserId, clerkLinkedAt: new Date() }, $unset: { password: "" } },
        );
        if (result.matchedCount || await mapped(clerkUserId)) return;
      } catch (error) {
        if (error.code !== 11000) throw error;
        if (await mapped(clerkUserId)) return;
      }
      throw new HttpError(409, "This Rankbit account is already linked.", "ACCOUNT_ALREADY_LINKED");
    },
  };
}
