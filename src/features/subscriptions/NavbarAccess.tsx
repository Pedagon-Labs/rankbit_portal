import { useEffect } from "react";
import { Link } from "react-router-dom";
import { apiNow, usingApi } from "../../services/api";
import { refreshAccess, useProfile } from "../../stores/portal";
import { useNow } from "./access";
import { navbarStatus } from "./navbar-status";
import "./navbar-access.css";

export default function NavbarAccess() {
  const profile = useProfile();
  const owner = profile?.user.id;
  const expiry = profile?.subscription?.expiry;
  const status = navbarStatus(profile?.subscription, useNow(1000));

  useEffect(() => {
    if (!usingApi || !owner) return;
    const controller = new AbortController();
    let pending = false;
    const refresh = () => {
      if (pending || document.hidden) return;
      pending = true;
      void refreshAccess(owner, controller.signal)
        .catch(() => undefined)
        .finally(() => { pending = false; });
    };
    const interval = window.setInterval(refresh, 30_000);
    const delay = expiry === undefined ? 0 : expiry - apiNow();
    const expiryRefresh = delay > 0 && delay < 2_147_483_000
      ? window.setTimeout(refresh, delay + 250) : undefined;
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    refresh();
    return () => {
      controller.abort();
      clearInterval(interval);
      clearTimeout(expiryRefresh);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [owner, expiry]);

  return (
    <div className="navbar-access">
      <strong>{status.title}</strong>
      {status.countdown && <span className="navbar-access-countdown" role="timer">{status.countdown}</span>}
      {status.detail && <small>{status.detail}</small>}
      {status.action && <Link to="/subscription">Get a pass</Link>}
    </div>
  );
}
