import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
const derive = promisify(scrypt);
const options = { N: 65536, r: 8, p: 1, maxmem: 80 * 1024 * 1024 };
const key = (password, salt) => derive(password, salt, 64, options);
const offlineSalt = randomBytes(32).toString("hex");
const durationMs = 7 * 24 * 60 * 60 * 1000;
const digest = (token) => createHash("sha256").update(token).digest("hex");
const cookieName = "rankbit_session";

export async function passwordRecord(password) {
  const salt = randomBytes(32).toString("hex");
  return { salt, hash: (await key(password, salt)).toString("hex") };
}
export async function matchesPassword(password, record) {
  const expected = record ? Buffer.from(record.hash, "hex") : Buffer.alloc(64);
  const actual = await key(password, record?.salt ?? offlineSalt);
  return timingSafeEqual(expected, actual) && Boolean(record);
}
export const publicUser = ({ _id, email, name, target, practiceTimer }) => ({
  id: _id,
  email,
  name,
  target,
  practiceTimer,
});
export const newAccount = (input, password) => ({
  _id: randomUUID(),
  email: input.email,
  name: input.name,
  password,
  target: "January session",
  practiceTimer: false,
  bookmarks: [],
  created: new Date(),
});
function tokenFrom(req) {
  const entry = req.headers.cookie
    ?.split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(cookieName + "="));
  const token = entry?.slice(cookieName.length + 1);
  return token && /^[a-f0-9]{64}$/.test(token) ? token : undefined;
}
const cookieOptions = (secure) => ({
  httpOnly: true,
  secure,
  sameSite: "lax",
  path: "/",
});
export async function createSession(db, req, res, userId, secure) {
  await removeSession(db, req);
  const token = randomBytes(32).toString("hex");
  await db
    .collection("sessions")
    .insertOne({
      _id: digest(token),
      userId,
      expires: new Date(Date.now() + durationMs),
    });
  res.cookie(cookieName, token, {
    ...cookieOptions(secure),
    maxAge: durationMs,
  });
}
export async function removeSession(db, req, res, secure) {
  const token = tokenFrom(req);
  if (token) await db.collection("sessions").deleteOne({ _id: digest(token) });
  res?.clearCookie(cookieName, cookieOptions(secure));
}
export async function authenticatedUser(db, req) {
  const token = tokenFrom(req);
  const session =
    token &&
    (await db
      .collection("sessions")
      .findOne({ _id: digest(token), expires: { $gt: new Date() } }));
  return session
    ? db
        .collection("users")
        .findOne({ _id: session.userId }, { projection: { password: 0 } })
    : null;
}
