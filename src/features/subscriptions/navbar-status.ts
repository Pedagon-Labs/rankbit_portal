import type { Subscription } from "../../types/index.ts";

export function navbarStatus(subscription: Subscription | undefined, now: number) {
  if (!subscription) return { title: "Trial available" };
  if (subscription.payment === "pending") return { title: "Payment pending" };
  if (subscription.payment === "failed") return { title: "Payment failed", action: true };
  const { plan, expiry } = subscription;
  if (expiry !== undefined && expiry <= now)
    return { title: plan === "trial" ? "Trial expired" : "Pass expired", action: true };
  if (plan === "trial" && expiry !== undefined) {
    const seconds = Math.max(0, Math.ceil((expiry - now) / 1000));
    const countdown = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map((value) => String(value).padStart(2, "0")).join(":");
    return { title: "Free trial", countdown };
  }
  if (plan === "session") return { title: "Session 1 Pass", detail: "Valid till January attempt" };
  if (plan === "seasonal") return { title: "Seasonal Pass", detail: "Valid till April attempt" };
  return { title: plan === "institution" ? "Institutional access" : "Free trial" };
}
