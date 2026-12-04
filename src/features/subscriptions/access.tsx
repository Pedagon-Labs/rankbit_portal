import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Zap } from "lucide-react";
import type { Subscription } from "../../types";
import { useProfile } from "../../stores/portal";
import { apiNow } from "../../services/api";
export const access = {
  trialMs: 86400000,
};
export function accessLabel(s: Subscription | undefined, now: number) {
  if (!s) return "Trial available";
  if (s.payment === "pending") return "Payment pending";
  if (s.payment === "failed") return "Payment failed";
  if (s.expiry !== undefined && s.expiry <= now)
    return s.plan === "trial" ? "Trial expired" : "Subscription expired";
  if (s.plan === "trial") {
    const minutes = Math.max(0, Math.ceil(((s.expiry ?? now) - now) / 60000));
    return (
      "Trial · " + Math.floor(minutes / 60) + "h " + (minutes % 60) + "m left"
    );
  }
  return s.plan === "institution"
    ? "Institutional access"
    : "Active " + (s.plan === "session" ? "Session 1 Pass" : "Seasonal Pass");
}
export function useNow(interval = 30000) {
  const [now, setNow] = useState(apiNow);
  useEffect(() => {
    const timer = setInterval(() => setNow(apiNow()), interval);
    return () => clearInterval(timer);
  }, [interval]);
  return now;
}
export function AccessBadge() {
  const profile = useProfile();
  const now = useNow();
  return (
    <Link to="/subscription" className="access-badge">
      <Zap size={16} />
      <span>
        {accessLabel(profile?.subscription, now)}
        <small>Manage access</small>
      </span>
    </Link>
  );
}

export function canStudy(
  profile: { user: { id: string }; subscription?: Subscription },
  now = apiNow(),
) {
  if (profile.user.id === "demo") return true;
  const s = profile.subscription;
  return Boolean(
    s &&
    s.payment !== "pending" &&
    s.payment !== "failed" &&
    (s.expiry === undefined || s.expiry > now),
  );
}
