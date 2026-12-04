export function clerkFixture() {
  const users = new Map();
  return {
    identity(email, { id = "user_" + (users.size + 1), verified = true } = {}) {
      users.set(id, {
        primaryEmailAddressId: "primary",
        emailAddresses: [{
          id: "primary", emailAddress: email,
          verification: { status: verified ? "verified" : "unverified" },
        }],
        firstName: "QA",
      });
      return id;
    },
    authentication: {
      authenticate(_req, _res, next) { next(); },
      userId(req) {
        const id = req.get("authorization")?.replace(/^Bearer /, "");
        return users.has(id) ? id : undefined;
      },
      async getUser(id) { return users.get(id); },
    },
  };
}
