export function subscriptionAccess(user, now = Date.now(), liveOrder) {
  const trialExpiry = user.trialExpires && new Date(user.trialExpires).getTime();
  const trial = Number.isFinite(trialExpiry) ? { plan: "trial", expiry: trialExpiry } : undefined;
  // Only the server-owned entitlement can represent a pass. Checkout orders
  // and Razorpay Test Mode access do not grant production entitlements.
  const subscription = user.subscription;
  const expiry = subscription?.expiry instanceof Date
    ? subscription.expiry.getTime() : subscription?.expiry;
  const stored = ["session", "seasonal"].includes(subscription?.plan) &&
    (subscription.payment === undefined || subscription.payment === "success") &&
    Number.isFinite(expiry)
    ? { plan: subscription.plan, expiry } : undefined;
  const purchased = liveOrder && { plan: liveOrder.plan, expiry: liveOrder.expiry.getTime() };
  const paid = purchased && (!stored || purchased.expiry >= stored.expiry) ? purchased : stored;

  if (paid && paid.expiry > now) return paid;
  if (trial && trial.expiry > now) return trial;
  if (!paid || (trial && trial.expiry >= paid.expiry)) return trial;
  return paid;
}

export async function currentAccess(db, user, now = Date.now()) {
  const order = await db.collection("payment_orders").findOne({
    owner: user._id, mode: "live", status: "captured",
    plan: { $in: ["session", "seasonal"] },
    expiry: { $type: "date" }, activatedAt: { $type: "date" },
  }, { sort: { expiry: -1 }, projection: { plan: 1, expiry: 1 } });
  return subscriptionAccess(user, now, order);
}
