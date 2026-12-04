import express from "express";
import { paymentService, paymentSettings } from "./payments.mjs";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { attemptService, HttpError, promptProjection, publicQuestion } from "./attempts.mjs";
import {
  authenticatedUser,
  createSession,
  matchesPassword,
  newAccount,
  passwordRecord,
  publicUser,
  removeSession,
} from "./auth.mjs";
const day = 86400000;
const identifier = z.string().min(1).max(140);
const email = z.email().max(254).trim().toLowerCase();
const loginSchema = z.object({ email, password: z.string().min(1).max(128) });
const registerSchema = loginSchema.extend({
  name: z.string().trim().min(1).max(80),
  password: z.string().min(10).max(128),
  consent: z.literal(true),
});
const startSchema = z.object({
  source: z.enum(["paper", "chapter", "custom"]),
  sourceId: identifier.optional(),
  mode: z.enum(["exam", "practice"]),
  ids: z.array(identifier).max(180).default([]),
  minutes: z.number().int().min(1).max(240).optional(),
});
const operation = {
  writer: z.uuid().optional(),
  sequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
};
const changeSchema = z.union([
  z.strictObject({ index: z.number().int().min(0).max(179), ...operation }),
  z
    .strictObject({
      questionId: identifier,
      value: z.string().max(40).nullable().optional(),
      review: z.boolean().optional(),
      check: z.literal(true).optional(),
      ...operation,
    })
    .refine(
      (data) =>
        data.value !== undefined ||
        data.review !== undefined ||
        data.check === true,
    ),
]).refine(({ writer, sequence }) => (writer === undefined) === (sequence === undefined));
const check = (schema, value) => {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new HttpError(
      400,
      result.error.issues[0]?.message ?? "Invalid request.",
    );
  return result.data;
};
function limit(max, windowMs) {
  return rateLimit({
    limit: max,
    windowMs,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({ error: "Too many requests. Try again later." }),
  });
}

export function createApp({
  db,
  assets,
  allowedOrigins,
  secureCookies = true,
  trustProxy = false,
  razorpay = paymentSettings({}),
  paymentGateway,
}) {
  const app = express();
  const users = db.collection("users");
  const attempts = attemptService(db);
  const payments = paymentService(db, razorpay, paymentGateway);
  const origins = new Set(allowedOrigins);
  let summary;
  app.disable("x-powered-by");
  if (trustProxy) app.set("trust proxy", "loopback");
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  app.post(
    "/api/payments/razorpay/webhook",
    limit(180, 60_000),
    express.raw({ type: "application/json", limit: "64kb" }),
    async (req, res) => {
      if (secureCookies && trustProxy && !req.secure)
        throw new HttpError(403, "Use HTTPS to access the API.");
      await payments.webhook(
        req.body,
        req.get("x-razorpay-signature"),
        req.get("x-razorpay-event-id"),
      );
      res.sendStatus(204);
    },
  );
  app.use((req, res, next) => {
    const origin = req.get("origin");
    if (origin && origins.has(origin)) {
      res.vary("Origin");
      res.set({
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
        "Access-Control-Expose-Headers": "X-Rankbit-Time",
      });
    }
    if (origin && !origins.has(origin))
      return res.status(403).json({ error: "Origin unavailable." });
    if (req.method === "OPTIONS") return res.sendStatus(204);
    if (
      !["GET", "HEAD"].includes(req.method) &&
      (!origin || !origins.has(origin))
    )
      return res.status(403).json({ error: "A trusted origin is required." });
    next();
  });
  app.use(express.json({ limit: "32kb" }));
  app.get("/health", async (_req, res) => {
    await db.command({ ping: 1 });
    const bank = await db
      .collection("catalogue")
      .findOne({ _id: "current" }, { projection: { _id: 1 } });
    res
      .status(bank ? 200 : 503)
      .json({ status: bank ? "ready" : "bank_missing" });
  });
  app.get("/assets/images/:file", limit(1500, 60_000), async (req, res) => {
    const image = await assets.find(req.params.file);
    if (!image) throw new HttpError(404, "Image unavailable.");
    res
      .type(image.type)
      .sendFile(image.path, { maxAge: "7d", immutable: true });
  });
  app.use("/api", (req, res, next) => {
    if (secureCookies && trustProxy && !req.secure)
      return res.status(403).json({ error: "Use HTTPS to access the API." });
    next();
  });
  app.use("/api", (_req, res, next) => {
    res.set("X-Rankbit-Time", String(Date.now()));
    next();
  });
  app.use("/api", limit(600, 60_000));
  const authLimit = limit(15, 15 * 60_000);
  app.post("/api/auth/register", authLimit, async (req, res) => {
    const input = check(registerSchema, req.body);
    const account = newAccount(input, await passwordRecord(input.password));
    try {
      await users.insertOne(account);
    } catch (error) {
      if (error.code === 11000)
        throw new HttpError(409, "An account already uses this email.");
      throw error;
    }
    await createSession(db, req, res, account._id, secureCookies);
    res.status(201).json(publicUser(account));
  });
  app.post("/api/auth/login", authLimit, async (req, res) => {
    const input = check(loginSchema, req.body);
    const account = await users.findOne({ email: input.email });
    if (!(await matchesPassword(input.password, account?.password)))
      throw new HttpError(401, "Email or password is incorrect.");
    await createSession(db, req, res, account._id, secureCookies);
    res.json(publicUser(account));
  });
  app.post("/api/auth/logout", async (req, res) => {
    await removeSession(db, req, res, secureCookies);
    res.json({ ok: true });
  });
  app.use("/api", async (req, _res, next) => {
    req.user = await authenticatedUser(db, req);
    if (!req.user) throw new HttpError(401, "Sign in to continue.");
    next();
  });

  const access = (user) =>
    user?.trialExpires
      ? { plan: "trial", expiry: new Date(user.trialExpires).getTime() }
      : undefined;
  app.get("/api/profile", async (req, res) => {
    res.json({
      user: publicUser(req.user),
      attempts: await attempts.list(req.user._id),
      bookmarks: req.user.bookmarks ?? [],
      subscription: access(req.user),
    });
  });
  app.patch("/api/profile", async (req, res) => {
    const input = check(
      z.strictObject({
        name: z.string().trim().min(1).max(80),
        target: z.enum(["January session", "April session"]),
        practiceTimer: z.boolean(),
      }),
      req.body,
    );
    await users.updateOne({ _id: req.user._id }, { $set: input });
    res.json(publicUser({ ...req.user, ...input }));
  });
  app.post("/api/trial", async (req, res) => {
    await users.updateOne(
      { _id: req.user._id, trialExpires: { $exists: false } },
      { $set: { trialExpires: new Date(Date.now() + day) } },
    );
    res.json(
      access(
        await users.findOne(
          { _id: req.user._id },
          { projection: { trialExpires: 1 } },
        ),
      ),
    );
  });
  const purchase = z.strictObject({
    plan: z.enum(["session", "seasonal"]),
    code: z.string().max(32).optional(),
  });
  const orderId = z.string().regex(/^rb_[a-f0-9]{30}$/);
  app.get("/api/payments", async (req, res) =>
    res.json(await payments.overview(req.user)),
  );
  app.post("/api/payments/quote", limit(40, 60_000), async (req, res) =>
    res.json(await payments.quote(req.user, check(purchase, req.body))),
  );
  app.post("/api/payments/orders", limit(15, 60_000), async (req, res) =>
    res
      .status(201)
      .json(await payments.create(req.user, check(purchase, req.body))),
  );
  app.get("/api/payments/orders/:id", limit(40, 60_000), async (req, res) =>
    res.json(await payments.status(req.user, check(orderId, req.params.id))),
  );
  app.post(
    "/api/payments/orders/:id/confirm",
    limit(30, 60_000),
    async (req, res) => {
      const input = check(
        z.strictObject({
          orderId: z.string().max(80),
          paymentId: z.string().max(80),
          signature: z.string().length(64),
        }),
        req.body,
      );
      res.json(
        await payments.confirm(req.user, check(orderId, req.params.id), input),
      );
    },
  );
  app.post("/api/feedback", limit(10, 60 * 60_000), async (req, res) => {
    const { message } = check(
      z.object({ message: z.string().trim().min(1).max(2000) }),
      req.body,
    );
    await db
      .collection("feedback")
      .insertOne({ userId: req.user._id, message, createdAt: new Date() });
    res.status(201).json({ ok: true });
  });
  app.get("/api/catalogue", async (_req, res) => {
    if (!summary || summary.until < Date.now()) {
      const value = await db
        .collection("catalogue")
        .findOne({ _id: "current" }, { projection: { _id: 0, importedAt: 0 } });
      if (!value) throw new HttpError(503, "The question bank is not ready.");
      summary = { value, until: Date.now() + 60_000 };
    }
    res.json(summary.value);
  });
  app.get("/api/questions/:id", async (req, res) => {
    const id = check(identifier, req.params.id);
    const doc = await db
      .collection("questions")
      .findOne(
        { _id: id },
        { projection: promptProjection },
      );
    if (!doc) throw new HttpError(404, "Question unavailable.");
    res.json(publicQuestion(doc));
  });
  app.get("/api/questions/:id/review", async (req, res) => {
    const id = check(identifier, req.params.id);
    const attemptId =
      req.query.attempt === undefined
        ? undefined
        : check(z.uuid(), req.query.attempt);
    res.json(await attempts.review(req.user._id, id, attemptId));
  });
  app.get("/api/attempts", async (req, res) =>
    res.json(await attempts.list(req.user._id)),
  );
  app.post("/api/attempts", limit(30, 60_000), async (req, res) =>
    res
      .status(201)
      .json(await attempts.start(req.user, check(startSchema, req.body))),
  );
  app.get("/api/attempts/:id", async (req, res) =>
    res.json(await attempts.get(req.user._id, check(z.uuid(), req.params.id))),
  );
  app.get("/api/attempts/:id/questions", async (req, res) => {
    const ids = check(z.string().transform((value) => value.split(","))
      .pipe(z.array(identifier).min(1).max(2)), req.query.ids);
    res.json(await attempts.prompts(req.user._id, check(z.uuid(), req.params.id), ids));
  });
  app.patch("/api/attempts/:id", async (req, res) =>
    res.json(
      await attempts.change(
        req.user._id,
        check(z.uuid(), req.params.id),
        check(changeSchema, req.body),
      ),
    ),
  );
  app.post("/api/attempts/:id/submit", async (req, res) =>
    res.json(
      await attempts.submit(req.user._id, check(z.uuid(), req.params.id)),
    ),
  );
  app.patch("/api/bookmarks/:id", async (req, res) => {
    const id = check(identifier, req.params.id);
    const { saved } = check(z.object({ saved: z.boolean() }), req.body);
    if (
      saved &&
      !(await db
        .collection("questions")
        .findOne({ _id: id }, { projection: { _id: 1 } }))
    )
      throw new HttpError(404, "Question unavailable.");
    const account = await users.findOneAndUpdate(
      { _id: req.user._id },
      saved ? { $addToSet: { bookmarks: id } } : { $pull: { bookmarks: id } },
      { returnDocument: "after", projection: { bookmarks: 1 } },
    );
    res.json(account.bookmarks ?? []);
  });
  app.use((_req, res) => res.status(404).json({ error: "Route unavailable." }));
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const status =
      error instanceof HttpError
        ? error.status
        : error.status === 400 || error.status === 413
          ? error.status
          : 500;
    if (status === 500) console.error(error.name, error.code ?? "");
    res.status(status).json({
      error:
        status === 500
          ? "Server error. Try again."
          : error instanceof HttpError
            ? error.message
            : "Invalid request.",
    });
  });
  return app;
}
