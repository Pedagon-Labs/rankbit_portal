import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import test from "node:test";
import { MongoClient } from "mongodb";
import { ensureIndexes } from "../backend/db.mjs";
import { currentAccess } from "../backend/access.mjs";
import { paymentService, paymentSettings } from "../backend/payments.mjs";

const mongo = process.env.RANKBIT_TEST_MONGODB_URI;
const hmac = (key, body) => createHmac("sha256", key).update(body).digest("hex");

test("live QA checkout verifies, captures, grants once and revokes on refund in isolation", { skip: !mongo }, async () => {
  const client = await MongoClient.connect(mongo);
  const db = client.db("rankbit_live_qa_" + randomUUID().replaceAll("-", ""));
  try {
    await ensureIndexes(db);
    const now = Date.now();
    const year = new Date(now).getUTCFullYear() + 1;
    const january = new Date(`${year}-01-31T23:59:59+05:30`);
    const april = new Date(`${year}-04-30T23:59:59+05:30`);
    const user = { _id: "qa-owner", email: "qa@example.test", trialExpires: new Date(now + 86400000) };
    const outsider = { _id: "outsider", email: "other@example.test" };
    const env = {
      RAZORPAY_KEY_ID: "rzp_test_fixture",
      RAZORPAY_KEY_SECRET: "test-checkout",
      RAZORPAY_WEBHOOK_SECRET: "test-hook",
      RAZORPAY_LIVE_KEY_ID: "rzp_live_fixture",
      RAZORPAY_LIVE_KEY_SECRET: "live-checkout",
      RAZORPAY_LIVE_WEBHOOK_SECRET: "live-hook",
      RAZORPAY_LIVE_QA_EMAILS: user.email,
      RAZORPAY_LIVE_QA_ENABLED: "true",
      RANKBIT_SESSION_PASS_EXPIRES_AT: january.toISOString(),
      RANKBIT_SEASONAL_PASS_EXPIRES_AT: april.toISOString(),
    };
    const providerOrders = new Map();
    const providerPayments = new Map();
    let captureCount = 0;
    const provider = async (path, body, mode) => {
      assert.equal(mode, "live");
      if (path === "orders") {
        const id = "order_fixture" + (providerOrders.size + 1);
        const order = { ...body, id, status: "created", amount_paid: 0 };
        providerOrders.set(id, order);
        return order;
      }
      const [kind, id, action] = path.split("/");
      if (kind === "orders") {
        if (action === "payments")
          return { items: [...providerPayments.values()].filter((p) => p.order_id === id) };
        return providerOrders.get(id);
      }
      const payment = providerPayments.get(id);
      if (action === "capture") {
        assert.equal(body.amount, payment.amount);
        assert.equal(body.currency, "INR");
        assert.equal(payment.status, "authorized");
        captureCount++;
        Object.assign(payment, { status: "captured", captured: true });
        Object.assign(providerOrders.get(payment.order_id), { status: "paid", amount_paid: payment.amount });
      }
      return payment;
    };
    const service = paymentService(db, paymentSettings(env), provider);
    const disabled = paymentService(db, paymentSettings({ ...env, RAZORPAY_LIVE_QA_ENABLED: "false" }), provider);
    const buy = (plan) => ({ plan, mode: "live" });
    await assert.rejects(disabled.create(user, buy("session")), { status: 403 });
    await assert.rejects(service.create(outsider, buy("session")), { status: 403 });
    const publicEnv = { ...env, RAZORPAY_LIVE_QA_ENABLED: "false",
      RAZORPAY_LIVE_QA_EMAILS: "", RAZORPAY_LIVE_PUBLIC_ENABLED: "true" };
    const publicService = paymentService(db, paymentSettings(publicEnv), provider);
    assert.equal((await publicService.overview(outsider)).mode, "live");
    const incomplete = paymentService(db, paymentSettings({
      ...publicEnv, RAZORPAY_LIVE_WEBHOOK_SECRET: "",
    }), provider);
    await assert.rejects(incomplete.create(outsider, buy("seasonal")), { status: 403 });
    const overview = await service.overview(user);
    assert.equal(overview.mode, "live");
    assert.deepEqual(overview.plans.map(({ regular, amount, coupon }) => [regular, amount, coupon]),
      [[19900, 9900, "LASTMILE"], [39900, 18900, "LASTMILE"]]);
    assert.ok(overview.plans.every(({ available }) => available));
    const session = await service.create(user, buy("session"));
    const seasonal = await publicService.create(user, buy("seasonal"));
    assert.deepEqual([session.amount, session.coupon, seasonal.amount, seasonal.coupon],
      [9900, "LASTMILE", 18900, "LASTMILE"]);
    assert.equal((await service.create(user, buy("session"))).id, session.id);
    await assert.rejects(service.status(outsider, session.id), { status: 404 });

    const addPayment = (order, id, status) => {
      const payment = { id, order_id: order.orderId, amount: order.amount, currency: "INR", status, captured: false };
      providerPayments.set(id, payment);
      return payment;
    };
    const signedEvent = (type, payment, key, eventId) => {
      const body = JSON.stringify({ event: type, payload: { payment: { entity: payment } } });
      return service.webhook(Buffer.from(body), hmac(key, body), eventId);
    };
    const payment = addPayment(session, "pay_sessionqa", "authorized");
    const confirm = {
      orderId: session.orderId, paymentId: payment.id,
      signature: hmac(env.RAZORPAY_LIVE_KEY_SECRET, session.orderId + "|" + payment.id),
    };
    await assert.rejects(service.confirm(user, session.id, {
      ...confirm, signature: hmac(env.RAZORPAY_KEY_SECRET, session.orderId + "|" + payment.id),
    }), { status: 400 });
    await signedEvent("payment.authorized", payment, env.RAZORPAY_WEBHOOK_SECRET, "evt_overlap");
    assert.equal((await currentAccess(db, user))?.plan, "trial");
    await service.cancel(user, session.id);
    assert.equal((await db.collection("payment_orders").findOne({ _id: session.id })).cancelledAt instanceof Date, true);
    assert.equal((await service.confirm(user, session.id, confirm)).status, "captured");
    const activated = await db.collection("payment_orders").findOne({ _id: session.id });
    assert.deepEqual(await currentAccess(db, user), { plan: "session", expiry: january.getTime() });
    await Promise.all([
      signedEvent("payment.captured", payment, env.RAZORPAY_LIVE_WEBHOOK_SECRET, "evt_overlap"),
      signedEvent("payment.captured", payment, env.RAZORPAY_LIVE_WEBHOOK_SECRET, "evt_overlap"),
      service.confirm(user, session.id, confirm),
    ]);
    assert.equal(await db.collection("payment_events").countDocuments({ mode: "live" }), 1);
    assert.deepEqual(await db.collection("payment_orders").findOne({ _id: session.id }), activated);
    assert.equal(captureCount, 1);

    const seasonalPayment = addPayment(seasonal, "pay_seasonalqa", "failed");
    assert.equal((await service.status(user, seasonal.id)).status, "failed");
    assert.equal((await currentAccess(db, user))?.plan, "session");
    Object.assign(seasonalPayment, { status: "authorized" });
    await signedEvent("payment.authorized", seasonalPayment, env.RAZORPAY_LIVE_WEBHOOK_SECRET, "evt_seasonal");
    assert.deepEqual(await currentAccess(db, user), { plan: "seasonal", expiry: april.getTime() });
    Object.assign(seasonalPayment, { status: "refunded", amount_refunded: seasonal.amount });
    for (let i = 0; i < 2; i++)
      await signedEvent("refund.processed", seasonalPayment, env.RAZORPAY_LIVE_WEBHOOK_SECRET, "evt_refund");
    assert.deepEqual(await currentAccess(db, user), { plan: "session", expiry: january.getTime() });
    assert.equal(captureCount, 2);
    assert.equal(await db.collection("payment_events").countDocuments({
      mode: "live", event: "refund.processed", orderId: seasonal.orderId,
      paymentId: seasonalPayment.id, status: "processed",
    }), 1);
    Object.assign(payment, { status: "refunded", amount_refunded: session.amount });
    await signedEvent("refund.processed", payment, env.RAZORPAY_LIVE_WEBHOOK_SECRET, "evt_refund_session");
    assert.deepEqual(await currentAccess(db, user), { plan: "trial", expiry: user.trialExpires.getTime() });
  } finally {
    await db.dropDatabase();
    await client.close();
  }
});
