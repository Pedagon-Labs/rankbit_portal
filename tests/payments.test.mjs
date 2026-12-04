import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import {
  nextPaymentState,
  paymentService,
  paymentOutcome,
  paymentSettings,
  resolvePrice,
  validSignature,
} from "../backend/payments.mjs";
import { createApp } from "../backend/app.mjs";
import { ensureIndexes } from "../backend/db.mjs";
import { clerkFixture } from "./clerk-fixture.mjs";

const link = "order_demo123";
const hmac = (secret, text) =>
  createHmac("sha256", secret).update(text).digest("hex");
test("LASTMILE pricing is derived on the server; expired and invalid coupons are rejected", () => {
  assert.deepEqual(resolvePrice("session", undefined, undefined, 0, true), {
    plan: "session",
    regular: 19900,
    amount: 9900,
    coupon: "LASTMILE",
  });
  assert.deepEqual(resolvePrice("seasonal", undefined, undefined, 0, true), {
    plan: "seasonal", regular: 39900, amount: 18900, coupon: "LASTMILE",
  });
  assert.equal(
    resolvePrice("seasonal", undefined, undefined, 0, false).amount,
    39900,
  );
  assert.throws(
    () => resolvePrice("seasonal", "LASTMILE", undefined, 0, false),
    /expired/,
  );
  assert.throws(
    () =>
      resolvePrice(
        "seasonal",
        "OTHER",
        { active: true, expiresAt: new Date(0) },
        1,
        true,
      ),
    /unavailable/,
  );
  assert.equal(
    resolvePrice(
      "seasonal",
      "  other  ",
      { active: true, expiresAt: new Date(100), type: "percent", value: 10 },
      1,
      true,
    ).amount,
    35910,
  );
});
test("Live API credentials cannot enable checkout", async () => {
  const payments = paymentService({ collection: () => ({}) }, paymentSettings({
    RAZORPAY_KEY_ID: "rzp_live_fixture",
    RAZORPAY_KEY_SECRET: "live-key-fixture",
    RAZORPAY_WEBHOOK_SECRET: "test-webhook-fixture",
    RAZORPAY_LIVE_WEBHOOK_SECRET: "live-webhook-fixture",
    RAZORPAY_TEST_EMAILS: "qa@example.test",
  }));
  const user = { email: "qa@example.test" };
  const overview = await payments.overview(user);
  assert.equal(overview.allowed, false);
  assert.deepEqual(overview.plans.map(({ amount, coupon }) => ({ amount, coupon })), [
    { amount: 9900, coupon: "LASTMILE" }, { amount: 18900, coupon: "LASTMILE" },
  ]);
  await assert.rejects(payments.create(user, { plan: "seasonal" }), { status: 403 });
});
test("payment verification requires exact order, currency and captured amount; refunds take precedence", () => {
  const local = { providerOrder: link, amount: 18900 };
  const order = {
    id: link,
    amount: 18900,
    currency: "INR",
    status: "paid",
    amount_paid: 18900,
  };
  const payment = {
    order_id: link,
    amount: 18900,
    currency: "INR",
    status: "captured",
    captured: true,
    amount_refunded: 0,
  };
  assert.equal(paymentOutcome(local, order, payment), "captured");
  assert.equal(
    paymentOutcome(local, order, {
      ...payment,
      status: "authorized",
      captured: false,
    }),
    "pending",
  );
  assert.equal(
    paymentOutcome(local, order, {
      ...payment,
      status: "failed",
      captured: false,
    }),
    "failed",
  );
  assert.equal(
    paymentOutcome(local, order, { ...payment, amount_refunded: 500 }),
    "refunded",
  );
  assert.throws(
    () => paymentOutcome(local, order, { ...payment, amount: 100 }),
    /could not be verified/,
  );
  assert.throws(
    () => paymentOutcome(local, order, { ...payment, currency: "USD" }),
    /could not be verified/,
  );
  assert.throws(
    () => paymentOutcome(local, order, { ...payment, order_id: "order_else" }),
    /could not be verified/,
  );
  assert.equal(nextPaymentState("refunded", "captured"), "refunded");
  assert.equal(nextPaymentState("captured", "failed"), "captured");
  assert.equal(
    validSignature("secret", Buffer.from("{}"), hmac("secret", "{}")),
    true,
  );
  assert.equal(
    validSignature("secret", Buffer.from("{ }"), hmac("secret", "{}")),
    false,
  );
});

const uri = process.env.RANKBIT_TEST_MONGODB_URI;
test(
  "HTTP checkout isolates test funds, validates callbacks and processes duplicate webhooks idempotently",
  { skip: !uri, timeout: 90000 },
  async () => {
    const client = await MongoClient.connect(uri);
    const db = client.db(
      "rankbit_payment_test_" + randomUUID().replaceAll("-", ""),
    );
    const secret = "checkout-fixture-secret",
      webhook = "webhook-fixture-secret",
      liveWebhook = "separate-live-webhook-fixture-secret",
      origin = "https://app.rankbit.in";
    const settings = paymentSettings({
      RAZORPAY_KEY_ID: "rzp_test_fixture",
      RAZORPAY_KEY_SECRET: secret,
      RAZORPAY_WEBHOOK_SECRET: webhook,
      RAZORPAY_LIVE_WEBHOOK_SECRET: liveWebhook,
      RAZORPAY_TEST_EMAILS: "qa@example.test,second@example.test",
      RAZORPAY_TEST_LASTMILE: "true",
    });
    const providerOrders = new Map();
    const providerPayments = new Map();
    let ordersCreated = 0;
    const gateway = async (path, body) => {
      if (path === "orders") {
        const order = {
          ...body,
          id: "order_fixture" + ++ordersCreated,
          status: "created",
          amount_paid: 0,
        };
        providerOrders.set(order.id, order);
        return order;
      }
      const [resource, id, relation] = path.split("/");
      if (relation === "payments")
        return {
          items: [...providerPayments.values()].filter(
            (p) => p.order_id === id,
          ),
        };
      return (resource === "orders" ? providerOrders : providerPayments).get(
        id,
      );
    };
    const clerk = clerkFixture();
    const app = createApp({
      db,
      assets: { find: async () => undefined },
      allowedOrigins: [origin],
      secureCookies: false,
      razorpay: settings,
      paymentGateway: gateway,
      authentication: clerk.authentication,
    });
    const server = app.listen(0, "127.0.0.1");
    try {
      await ensureIndexes(db);
      const url = "http://127.0.0.1:" + server.address().port;
      async function request(
        path,
        method = "GET",
        body,
        token = "",
        headers = {},
        raw = false,
      ) {
        const r = await fetch(url + "/api" + path, {
          method,
          headers: {
            ...(token ? { Authorization: "Bearer " + token } : {}),
            ...(body === undefined
              ? {}
              : { "Content-Type": "application/json" }),
            ...(!raw ? { Origin: origin } : {}),
            ...headers,
          },
          body:
            body === undefined ? undefined : raw ? body : JSON.stringify(body),
        });
        return {
          status: r.status,
          body: r.status === 204 ? null : await r.json(),
        };
      }
      const signup = async (email) => {
        const token = clerk.identity(email);
        assert.equal((await request("/profile", "GET", undefined, token)).status, 200);
        assert.equal((await request("/onboarding", "POST", { name: "QA", studentClass: "class-12" }, token)).status, 200);
        return token;
      };
      const main = await signup("qa@example.test"),
        second = await signup("second@example.test"),
        outsider = await signup("outsider@example.test");
      const call = (path, method, body, token = main) =>
        request(path, method, body, token);
      const startingTrial = (await call("/profile")).body.subscription;
      assert.equal(startingTrial.plan, "trial");
      assert.equal(
        (
          await call(
            "/payments/orders",
            "POST",
            { plan: "seasonal" },
            outsider,
          )
        ).status,
        403,
      );
      assert.equal(
        (await call("/payments/orders", "POST", { plan: "session" })).status,
        403,
      );
      assert.equal(
        (
          await call("/payments/orders", "POST", {
            plan: "seasonal",
            amount: 1,
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await call("/payments/orders", "POST", {
            plan: "seasonal",
            code: "MISSING",
          })
        ).status,
        400,
      );
      await db
        .collection("payment_coupons")
        .insertOne({
          _id: "LIMITED",
          mode: "test",
          active: true,
          expiresAt: new Date(Date.now() + 60000),
          type: "fixed",
          value: 500,
          maxRedemptions: 1,
        });
      const competing = await Promise.all([
        call("/payments/orders", "POST", { plan: "seasonal", code: "LIMITED" }),
        call(
          "/payments/orders",
          "POST",
          { plan: "seasonal", code: "LIMITED" },
          second,
        ),
      ]);
      assert.deepEqual(competing.map((r) => r.status).sort(), [201, 409]);
      const created = await call("/payments/orders", "POST", {
        plan: "seasonal",
      });
      assert.equal(created.status, 201);
      assert.equal(created.body.amount, 18900);
      const p = "/payments/orders/" + created.body.id,
        orderId = created.body.orderId,
        paymentId = "pay_test456";
      assert.equal(
        (await call("/payments/orders", "POST", { plan: "seasonal" })).body
          .orderId,
        orderId,
      );
      assert.equal(
        (await call(p, "GET", undefined, second)).status,
        404,
      );
      assert.equal((await call(p)).body.status, "pending");
      assert.equal(
        (
          await call(p + "/confirm", "POST", {
            orderId,
            paymentId,
            signature: "0".repeat(64),
          })
        ).status,
        400,
      );
      const valid = {
        orderId,
        paymentId,
        signature: hmac(secret, orderId + "|" + paymentId),
      };
      providerPayments.set(paymentId, {
        id: paymentId,
        order_id: orderId,
        amount: 18900,
        currency: "INR",
        status: "failed",
        captured: false,
      });
      assert.equal((await call(p)).body.status, "failed");
      Object.assign(providerPayments.get(paymentId), {
        status: "captured",
        captured: true,
        amount_refunded: 0,
      });
      Object.assign(providerOrders.get(orderId), {
        status: "paid",
        amount_paid: 18900,
      });
      const hookPath = "/payments/razorpay/webhook";
      const raw = JSON.stringify({
        event: "payment.captured",
        payload: { payment: { entity: { id: paymentId, order_id: orderId } } },
      });
      const event = {
        "x-razorpay-event-id": "evt_duplicate",
        "x-razorpay-signature": hmac(webhook, raw),
      };
      const localBeforeLive = await db.collection("payment_orders").findOne({ _id: created.body.id });
      assert.equal((await request("/payments")).status, 401);
      assert.equal((await request(hookPath, "GET")).status, 401);
      assert.equal((await request(hookPath, "POST", raw, "", {}, true)).status, 400);
      const liveEvent = { ...event, "x-razorpay-signature": hmac(liveWebhook, raw) };
      assert.equal((await request(hookPath, "POST", raw + "\n", "", liveEvent, true)).status, 400);
      const liveResults = await Promise.all([
        request(hookPath, "POST", raw, "", liveEvent, true),
        request(hookPath, "POST", raw, "", { ...liveEvent, Origin: "https://untrusted.example" }, true),
      ]);
      assert.deepEqual(liveResults.map((result) => result.status), [204, 204]);
      const eventRecords = db.collection("payment_events");
      assert.equal(await eventRecords.countDocuments({ mode: "live" }), 1);
      assert.equal((await eventRecords.findOne({ mode: "live" })).status, "verification_only");
      assert.deepEqual(await db.collection("payment_orders").findOne({ _id: created.body.id }), localBeforeLive);
      assert.deepEqual((await call("/profile")).body.subscription, startingTrial);
      assert.equal(
        (await request(hookPath, "POST", raw + " ", "", event, true)).status,
        400,
      );
      const concurrent = await Promise.all([
        request(hookPath, "POST", raw, "", event, true),
        request(hookPath, "POST", raw, "", event, true),
        call(p + "/confirm", "POST", valid),
      ]);
      assert.deepEqual(
        concurrent.map((x) => x.status),
        [204, 204, 200],
      );
      assert.equal(await eventRecords.countDocuments({ mode: "test" }), 1);
      assert.equal(await eventRecords.countDocuments({ mode: "live" }), 1);
      const paid = (await call(p)).body;
      assert.equal(paid.status, "captured");
      assert.equal(paid.testAccessActive, true);
      assert.equal(
        (await call(p + "/confirm", "POST", valid)).body.testExpiresAt,
        paid.testExpiresAt,
      );
      assert.deepEqual((await call("/profile")).body.subscription, startingTrial);
      await db
        .collection("payment_orders")
        .updateOne(
          { _id: created.body.id },
          { $set: { expiry: new Date(Date.now() - 1000) } },
        );
      assert.equal((await call(p)).body.testAccessActive, false);
      Object.assign(providerPayments.get(paymentId), {
        status: "refunded",
        amount_refunded: 18900,
      });
      const refund = JSON.stringify({
        event: "refund.processed",
        payload: { refund: { entity: { payment_id: paymentId } } },
      });
      assert.equal(
        (
          await request(
            hookPath,
            "POST",
            refund,
            "",
            {
              "x-razorpay-event-id": "evt_refund",
              "x-razorpay-signature": hmac(webhook, refund),
            },
            true,
          )
        ).status,
        204,
      );
      assert.equal((await call(p)).body.status, "refunded");
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await db.dropDatabase();
      await client.close();
    }
  },
);
