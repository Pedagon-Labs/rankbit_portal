import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { HttpError } from "./attempts.mjs";

const plans = {
  session: { regular: 19900, promo: 9900 },
  seasonal: { regular: 39900, promo: 18900 },
};
const events = new Set([
  "payment.authorized",
  "payment.captured",
  "payment.failed",
  "order.paid",
  "refund.processed",
]);
const validCode = /^[A-Z0-9][A-Z0-9_-]{1,31}$/;
const validProviderId = (id, prefix) =>
  typeof id === "string" &&
  new RegExp("^" + prefix + "_[A-Za-z0-9]{4,60}$").test(id);
const normalize = (value) =>
  String(value ?? "")
    .trim()
    .toUpperCase();
const isoTime = (value) => (value ? Date.parse(value) : NaN);
const configuredExpiry = (value) =>
  /(?:Z|[+-]\d\d:\d\d)$/i.test(value ?? "") ? Date.parse(value) : NaN;

export function validSignature(secret, message, signature) {
  return (
    typeof secret === "string" &&
    secret.length > 0 &&
    typeof signature === "string" &&
    /^[a-f0-9]{64}$/i.test(signature) &&
    timingSafeEqual(
      createHmac("sha256", secret).update(message).digest(),
      Buffer.from(signature, "hex"),
    )
  );
}

export function paymentSettings(env) {
  const emails = new Set(
    (env.RAZORPAY_TEST_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
  const activePlans = new Set(
    (env.RAZORPAY_TEST_PLANS ?? "seasonal")
      .split(",")
      .map((p) => p.trim())
      .filter((p) => Object.hasOwn(plans, p)),
  );
  const testHours = Number(env.RAZORPAY_TEST_ACCESS_HOURS ?? 24);
  if (!Number.isInteger(testHours) || testHours < 1 || testHours > 168)
    throw new Error("Invalid Razorpay test access interval.");
  return {
    key: env.RAZORPAY_KEY_ID,
    secret: env.RAZORPAY_KEY_SECRET,
    webhook: env.RAZORPAY_WEBHOOK_SECRET,
    liveWebhook: env.RAZORPAY_LIVE_WEBHOOK_SECRET,
    liveKey: env.RAZORPAY_LIVE_KEY_ID,
    liveSecret: env.RAZORPAY_LIVE_KEY_SECRET,
    liveQaEnabled: env.RAZORPAY_LIVE_QA_ENABLED === "true",
    livePublicEnabled: env.RAZORPAY_LIVE_PUBLIC_ENABLED === "true",
    liveQaEmails: new Set((env.RAZORPAY_LIVE_QA_EMAILS ?? "")
      .split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)),
    liveExpiry: {
      session: configuredExpiry(env.RANKBIT_SESSION_PASS_EXPIRES_AT),
      seasonal: configuredExpiry(env.RANKBIT_SEASONAL_PASS_EXPIRES_AT),
    },
    emails,
    activePlans,
    testHours,
    promoUntil: isoTime(env.RANKBIT_LASTMILE_EXPIRES_AT),
    promoTest: env.RAZORPAY_TEST_LASTMILE !== "false",
  };
}

export function resolvePrice(plan, code, coupon, now, promotion) {
  const spec = plans[plan];
  if (!spec) throw new HttpError(400, "Choose a Rankbit pass.");
  const requested = normalize(code);
  if (requested && !validCode.test(requested))
    throw new HttpError(400, "Invalid coupon code.");
  if (requested === "LASTMILE" && !promotion)
    throw new HttpError(400, "LASTMILE has expired.");
  if ((!requested || requested === "LASTMILE") && promotion)
    return {
      plan,
      regular: spec.regular,
      amount: spec.promo,
      coupon: "LASTMILE",
    };
  if (!requested) return { plan, regular: spec.regular, amount: spec.regular };
  if (
    !coupon ||
    coupon.active !== true ||
    !(coupon.expiresAt instanceof Date) ||
    coupon.expiresAt.getTime() <= now ||
    (coupon.plans && !coupon.plans.includes(plan))
  )
    throw new HttpError(
      400,
      "This coupon is unavailable for the selected pass.",
    );
  const amount =
    coupon.type === "fixed" && Number.isInteger(coupon.value)
      ? spec.regular - coupon.value
      : coupon.type === "percent" && Number.isInteger(coupon.value)
        ? Math.floor((spec.regular * (100 - coupon.value)) / 100)
        : NaN;
  if (!Number.isInteger(amount) || amount < 100 || amount >= spec.regular)
    throw new HttpError(400, "This coupon has an invalid discount.");
  return { plan, regular: spec.regular, amount, coupon: requested };
}

export function paymentOutcome(local, order, payment) {
  if (
    order.id !== local.providerOrder ||
    order.amount !== local.amount ||
    order.currency !== "INR" ||
    payment.order_id !== local.providerOrder ||
    payment.amount !== local.amount ||
    payment.currency !== "INR"
  )
    throw new HttpError(
      409,
      "Payment amount, currency or order could not be verified.",
    );
  if (
    payment.status === "refunded" ||
    payment.amount_refunded > 0 ||
    payment.refund_status === "full" ||
    payment.refund_status === "partial"
  )
    return "refunded";
  if (
    payment.status === "captured" &&
    payment.captured === true &&
    order.status === "paid" &&
    order.amount_paid === local.amount
  )
    return "captured";
  if (payment.status === "failed") return "failed";
  return "pending";
}

export function nextPaymentState(current, observed) {
  if (
    current === "refunded" ||
    (current === "captured" && observed !== "refunded")
  )
    return current;
  if (current === "failed" && observed === "pending") return current;
  return observed;
}

export function paymentService(db, settings, gateway) {
  const orders = db.collection("payment_orders");
  const coupons = db.collection("payment_coupons");
  const received = db.collection("payment_events");
  const liveWebhook = settings.liveWebhook !== settings.webhook ? settings.liveWebhook : undefined;
  const configured = Boolean(
    /^rzp_test_[A-Za-z0-9]+$/.test(settings.key ?? "") &&
    settings.secret &&
    settings.webhook,
  );
  const liveConfigured = Boolean(liveWebhook && settings.liveKey?.startsWith("rzp_live_") &&
    settings.liveSecret && settings.liveSecret !== settings.secret);
  const allowed = (user, mode) => mode === "live"
    ? liveConfigured && (settings.livePublicEnabled ||
        (settings.liveQaEnabled && settings.liveQaEmails.has(user.email))) &&
      Object.values(settings.liveExpiry).every(Number.isFinite)
    : configured && settings.emails.has(user.email);
  const assertAllowed = (user, mode) => {
    if (!allowed(user, mode))
      throw new HttpError(
        403,
        "Checkout is limited to authorized Rankbit accounts.",
      );
  };
  const promo = () =>
    Number.isFinite(settings.promoUntil)
      ? Date.now() < settings.promoUntil
      : settings.promoTest;
  const publicOrder = (order) => ({
    id: order._id,
    orderId: order.providerOrder,
    status: order.mode === "live" && order.cancelledAt && order.status === "pending"
      ? "cancelled" : order.status,
    plan: order.plan,
    amount: order.amount,
    ...(order.expiry ? { [order.mode === "live" ? "expiresAt" : "testExpiresAt"]: order.expiry.getTime() } : {}),
    ...(order.mode === "test" ? {
      testAccessActive: order.status === "captured" && order.expiry?.getTime() > Date.now(),
    } : {}),
    mode: order.mode,
  });
  async function provider(path, body, mode = "test") {
    if (gateway) return gateway(path, body, mode);
    const key = mode === "live" ? settings.liveKey : settings.key;
    const secret = mode === "live" ? settings.liveSecret : settings.secret;
    let response;
    try {
      response = await fetch("https://api.razorpay.com/v1/" + path, {
        method: body ? "POST" : "GET",
        signal: AbortSignal.timeout(10000),
        headers: {
          Authorization:
            "Basic " +
            Buffer.from(key + ":" + secret).toString(
              "base64",
            ),
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new HttpError(
        503,
        "Razorpay could not be reached. Check payment status before retrying.",
      );
    }
    if (!response.ok) {
      const error = new HttpError(
        503,
        "Razorpay could not complete this request.",
      );
      error.definitive =
        response.status >= 400 &&
        response.status < 500 &&
        response.status !== 408 &&
        response.status !== 429;
      throw error;
    }
    return response.json();
  }
  async function pricing(plan, code) {
    const key = normalize(code);
    const coupon =
      key && key !== "LASTMILE"
        ? await coupons.findOne({ _id: key, mode: "test" })
        : undefined;
    return {
      price: resolvePrice(plan, key, coupon, Date.now(), promo()),
      coupon,
    };
  }
  function livePrice(plan, code) {
    if (!(settings.liveExpiry[plan] > Date.now()))
      throw new HttpError(403, "This pass validity period has ended.");
    if (normalize(code) && normalize(code) !== "LASTMILE")
      throw new HttpError(400, "LASTMILE is the only coupon available for live QA.");
    return resolvePrice(plan, "LASTMILE", undefined, Date.now(), true);
  }
  async function reconcile(local, paymentId) {
    if (!validProviderId(paymentId, "pay"))
      throw new HttpError(400, "Invalid payment identifier.");
    const mode = local.mode;
    const fetchPayment = () => Promise.all([
      provider("payments/" + paymentId, undefined, mode),
      provider("orders/" + local.providerOrder, undefined, mode),
    ]);
    let [payment, order] = await fetchPayment();
    if (payment.id !== paymentId)
      throw new HttpError(409, "Payment identifier could not be verified.");
    let observed = paymentOutcome(local, order, payment);
    if (mode === "live" && payment.status === "authorized" && observed === "pending" &&
        local.accessUntil?.getTime() > Date.now() && order.status !== "paid" &&
        !["captured", "refunded"].includes(local.status)) {
      try {
        await provider("payments/" + paymentId + "/capture", { amount: local.amount, currency: "INR" }, mode);
      } catch (error) {
        // A concurrent callback, or Razorpay auto-capture, may have won.
        [payment, order] = await fetchPayment();
        if (payment.id !== paymentId || paymentOutcome(local, order, payment) !== "captured") throw error;
      }
      [payment, order] = await fetchPayment();
      if (payment.id !== paymentId) throw new HttpError(409, "Payment identifier could not be verified.");
      observed = paymentOutcome(local, order, payment);
    }
    for (let retry = 0; retry < 5; retry++) {
      const previous = await orders.findOne({ _id: local._id, mode });
      if (!previous) throw new HttpError(404, "Payment order unavailable.");
      const status = nextPaymentState(previous.status, observed);
      if (status === previous.status) return previous;
      if (
        previous.paymentId &&
        previous.status === "captured" &&
        previous.paymentId !== paymentId
      )
        return previous;
      const update = {
        $set: { status, paymentId, updatedAt: new Date() },
        $inc: { version: 1 },
      };
      if (status === "captured") {
        update.$set.expiry = mode === "live" ? previous.accessUntil
          : new Date(Date.now() + settings.testHours * 3600000);
        update.$set.activatedAt = new Date();
      }
      update.$unset = { cancelledAt: "" };
      if (status === "refunded" || (mode === "test" && status === "captured"))
        update.$unset.checkoutKey = "";
      const saved = await orders.findOneAndUpdate(
        { _id: previous._id, mode, version: previous.version },
        update,
        { returnDocument: "after" },
      );
      if (saved) return saved;
    }
    throw new HttpError(409, "Payment status changed. Try again.");
  }
  async function owned(user, id) {
    const order = await orders.findOne({
      _id: id,
      owner: user._id,
    });
    if (!order) throw new HttpError(404, "Payment order unavailable.");
    if (order.mode === "test") assertAllowed(user, "test");
    if (order.mode === "live" && !liveConfigured)
      throw new HttpError(503, "Live payment reconciliation is unavailable.");
    return order;
  }
  return {
    async overview(user) {
      const mode = allowed(user, "live") ? "live" : "test";
      const canCheckout = allowed(user, mode);
      const recentModes = [...(allowed(user, "test") ? ["test"] : []), ...(liveConfigured ? ["live"] : [])];
      const recent = recentModes.length
        ? await orders
            .find({
              owner: user._id,
              mode: { $in: recentModes },
              providerOrder: { $exists: true },
            })
            .sort({ createdAt: -1 })
            .limit(5)
            .toArray()
        : [];
      return {
        mode,
        allowed: canCheckout,
        plans: Object.entries(plans).map(([plan, spec]) => ({
          plan,
          regular: spec.regular,
          amount: mode === "live" || promo() ? spec.promo : spec.regular,
          coupon: mode === "live" || promo() ? "LASTMILE" : null,
          available: canCheckout && (mode === "live"
            ? settings.liveExpiry[plan] > Date.now() : settings.activePlans.has(plan)),
        })),
        recent: recent.map(publicOrder),
      };
    },
    async quote(user, { plan, code, mode = "test" }) {
      assertAllowed(user, mode);
      if (mode === "live") return livePrice(plan, code);
      if (!settings.activePlans.has(plan))
        throw new HttpError(403, "This pass is not enabled for the test.");
      const { price, coupon } = await pricing(plan, code);
      if (
        coupon?.maxRedemptions !== undefined &&
        (coupon.reservations?.length ?? 0) >= coupon.maxRedemptions
      )
        throw new HttpError(
          409,
          "This coupon has reached its redemption limit.",
        );
      return price;
    },
    async create(user, { plan, code, mode = "test" }) {
      assertAllowed(user, mode);
      if (mode === "test" && !settings.activePlans.has(plan))
        throw new HttpError(403, "This pass is not enabled for the test.");
      const { price, coupon } = mode === "live" ? { price: livePrice(plan, code) } : await pricing(plan, code);
      const key = mode === "live" ? settings.liveKey : settings.key;
      const accessUntil = mode === "live" ? new Date(settings.liveExpiry[plan]) : undefined;
      const checkoutKey = createHash("sha256")
        .update(
          JSON.stringify([user._id, price.plan, price.amount, price.coupon,
            ...(mode === "live" ? [mode, accessUntil.toISOString()] : [])]),
        )
        .digest("hex");
      const previous = await orders.findOne({ checkoutKey, mode });
      if (mode === "live" && previous?.status === "captured")
        throw new HttpError(409, "This pass is already paid.");
      if (previous?.providerOrder && previous.cancelledAt && previous.status === "pending")
        await orders.updateOne({ _id: previous._id, mode, status: "pending" }, { $unset: { cancelledAt: "" } });
      if (previous?.providerOrder)
        return { ...publicOrder(previous), key, ...price };
      if (previous)
        throw new HttpError(
          409,
          "This checkout is being prepared or needs reconciliation.",
        );
      const record = {
        _id: "rb_" + randomBytes(15).toString("hex"),
        owner: user._id,
        mode,
        ...(accessUntil && { accessUntil }),
        ...price,
        currency: "INR",
        checkoutKey,
        status: "creating",
        createdAt: new Date(),
        version: 0,
      };
      try {
        await orders.insertOne(record);
      } catch (error) {
        if (error.code === 11000)
          throw new HttpError(409, "This checkout is already being prepared.");
        throw error;
      }
      let reserved = false;
      try {
        if (coupon?.maxRedemptions !== undefined) {
          if (
            !Number.isInteger(coupon.maxRedemptions) ||
            coupon.maxRedemptions < 1 ||
            coupon.maxRedemptions > 100000
          )
            throw new HttpError(
              400,
              "This coupon has an invalid redemption limit.",
            );
          const result = await coupons.updateOne(
            {
              _id: coupon._id,
              mode: "test",
              active: true,
              expiresAt: { $gt: new Date() },
              maxRedemptions: coupon.maxRedemptions,
              $expr: {
                $lt: [
                  { $size: { $ifNull: ["$reservations", []] } },
                  "$maxRedemptions",
                ],
              },
            },
            { $addToSet: { reservations: record._id } },
          );
          if (!result.matchedCount)
            throw new HttpError(
              409,
              "This coupon has reached its redemption limit.",
            );
          reserved = true;
        }
        const order = await provider("orders", {
          amount: price.amount,
          currency: "INR",
          receipt: record._id,
          partial_payment: false,
        }, mode);
        if (
          !validProviderId(order.id, "order") ||
          order.receipt !== record._id ||
          order.amount !== price.amount ||
          order.currency !== "INR"
        )
          throw new HttpError(502, "Razorpay returned an unexpected order.");
        const saved = await orders.findOneAndUpdate(
          { _id: record._id, mode },
          { $set: { providerOrder: order.id, status: "pending" } },
          { returnDocument: "after" },
        );
        return { ...publicOrder(saved), key, ...price };
      } catch (error) {
        if (error.definitive || error.status === 409 || error.status === 400) {
          if (reserved)
            await coupons.updateOne(
              { _id: coupon._id },
              { $pull: { reservations: record._id } },
            );
          await orders.updateOne(
            { _id: record._id },
            {
              $set: { status: "creation_failed" },
              $unset: { checkoutKey: "" },
            },
          );
        }
        throw error;
      }
    },
    async confirm(user, id, input) {
      const local = await owned(user, id);
      if (
        !local.providerOrder ||
        local.providerOrder !== input.orderId ||
        !validProviderId(input.paymentId, "pay") ||
        !validSignature(
          local.mode === "live" ? settings.liveSecret : settings.secret,
          local.providerOrder + "|" + input.paymentId,
          input.signature,
        )
      )
        throw new HttpError(400, "Payment signature could not be verified.");
      return publicOrder(await reconcile(local, input.paymentId));
    },
    async status(user, id) {
      const local = await owned(user, id);
      if (!local.providerOrder || local.status === "refunded")
        return publicOrder(local);
      const payments = await provider(
        "orders/" + local.providerOrder + "/payments", undefined, local.mode,
      );
      const match =
        payments.items?.find(
          (p) =>
            p.id === local.paymentId &&
            (p.status === "captured" || p.status === "refunded"),
        ) ??
        payments.items?.find(
          (p) => p.status === "captured" || p.status === "refunded",
        ) ??
        payments.items?.find((p) => p.status === "authorized") ??
        payments.items?.find((p) => p.status === "failed");
      return publicOrder(match ? await reconcile(local, match.id) : local);
    },
    async cancel(user, id) {
      const local = await owned(user, id);
      if (local.mode === "live") await orders.updateOne(
        { _id: id, mode: "live", status: "pending" },
        { $set: { cancelledAt: new Date() } },
      );
    },
    async webhook(raw, signature, eventId) {
      if (!Buffer.isBuffer(raw))
        throw new HttpError(400, "Invalid webhook signature.");
      const mode = validSignature(liveWebhook, raw, signature)
        ? "live"
        : configured && validSignature(settings.webhook, raw, signature) ? "test" : undefined;
      if (!mode) throw new HttpError(400, "Invalid webhook signature.");
      if (
        typeof eventId !== "string" ||
        !/^[A-Za-z0-9_-]{1,120}$/.test(eventId)
      )
        throw new HttpError(400, "Missing webhook event identifier.");
      const receiptId = mode === "live" ? "live:" + eventId : eventId;
      if (await received.findOne({ _id: receiptId, mode, processedAt: { $exists: true } })) return;
      let body;
      try {
        body = JSON.parse(raw.toString("utf8"));
      } catch {
        throw new HttpError(400, "Invalid webhook payload.");
      }
      if (!events.has(body?.event)) return;
      const eventPayment = body.payload?.payment?.entity;
      const refund = body.payload?.refund?.entity;
      const paymentId = eventPayment?.id ?? refund?.payment_id;
      if (!validProviderId(paymentId, "pay"))
        throw new HttpError(400, "Webhook payment identifier is invalid.");
      let orderId = eventPayment?.order_id ?? body.payload?.order?.entity?.id;
      if (!orderId && (mode === "test" || liveConfigured))
        orderId = (await provider("payments/" + paymentId, undefined, mode)).order_id;
      const local = validProviderId(orderId, "order")
        ? await orders.findOne({ mode, providerOrder: orderId }) : undefined;
      if (mode === "live" && !liveConfigured && (local || (!orderId &&
          await orders.findOne({ mode: "live" }, { projection: { _id: 1 } }))))
        throw new HttpError(503, "Live payment reconciliation is unavailable.");
      if (mode === "live" && !local) {
        await received.updateOne(
          { _id: receiptId },
          { $setOnInsert: { mode, event: body.event, verifiedAt: new Date(), status: "verification_only" } },
          { upsert: true },
        );
        return;
      }
      if (!validProviderId(orderId, "order"))
        throw new HttpError(400, "Webhook order identifier is invalid.");
      if (!local) return;
      const saved = await reconcile(local, paymentId);
      if (mode === "live" && saved.paymentId === paymentId &&
          body.event === "refund.processed" && saved.status !== "refunded")
        throw new HttpError(503, "Razorpay has not confirmed the refund yet.");
      if (mode === "live" && saved.status === "pending" &&
          ["payment.captured", "order.paid", "refund.processed"].includes(body.event))
        throw new HttpError(503, "Razorpay payment status has not caught up.");
      await received.updateOne(
        { _id: receiptId },
        [{ $set: { mode, event: body.event, orderId, paymentId, status: "processed",
          processedAt: { $ifNull: ["$processedAt", new Date()] } } }],
        { upsert: true },
      );
    },
  };
}
