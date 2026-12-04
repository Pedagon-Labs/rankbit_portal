import { SignIn, SignUp } from "@clerk/react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { Brand } from "../../components/ui";
import { api } from "../../services/api";
import { restoreProfile, usePortal, useProfile } from "../../stores/portal";

function Layout({ children }: { children: ReactNode }) {
  return (
    <main className="auth-layout">
      <section className="auth-intro">
        <div className="auth-intro-inner">
          <Brand />
          <div className="auth-intro-copy">
            <p className="eyebrow">JEE MAIN PRACTICE</p>
            <h2>Prepare for JEE Main.</h2>
            <p>Practise past papers, review mistakes, and track your progress.</p>
          </div>
        </div>
      </section>
      <section className="auth-main">{children}</section>
    </main>
  );
}

export default function ClerkAuth() {
  const { pathname, state } = useLocation();
  const active = usePortal((s) => s.active);
  const pending = useProfile()?.onboardingRequired;
  const signedIn = usePortal((s) => s.clerkSignedIn);
  const linkRequired = usePortal((s) => s.linkRequired);
  const logout = usePortal((s) => s.logout);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const signup = pathname.startsWith("/signup");
  const recovery = pathname.startsWith("/forgot-password");
  const linking = pathname === "/link-account";
  const from = typeof state?.from === "string" &&
    /^\/(?!\/)/.test(state.from) && !state.from.includes("\\") ? state.from : "/";

  if (active) return <Navigate to={pending ? "/onboarding" : from} replace />;
  if (signedIn && linkRequired && !linking)
    return <Navigate to="/link-account" state={state} replace />;
  if (!signedIn && linking) return <Navigate to="/login" state={state} replace />;

  async function link(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password"));
    setBusy(true);
    setError("");
    try {
      await api("/api/auth/link", "POST", { password });
      await restoreProfile();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to link your account.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Layout>
      {signedIn ? (
        <div className="auth-card">
          <h1>{linking ? "Link your Rankbit account" : "Connect your Rankbit account"}</h1>
          {linking ? (
            <form className="stack" onSubmit={link}>
              <p>Enter your previous Rankbit password to keep your existing progress and access.</p>
              <label>
                Previous Rankbit password
                <input name="password" type="password" autoComplete="current-password" maxLength={128} required />
              </label>
              {error && <p role="alert">{error}</p>}
              <button className="button primary" disabled={busy}>Link account</button>
              <p>Forgot your previous Rankbit password? Contact Rankbit support for help with your existing records.</p>
            </form>
          ) : (
            <button className="button primary" onClick={() => void restoreProfile().catch(() => undefined)}>Retry connection</button>
          )}
          <button className="button secondary" onClick={logout}>Sign out of Clerk</button>
        </div>
      ) : signup ? (
        <SignUp path="/signup" routing="path" fallbackRedirectUrl={from} />
      ) : (
        <div>
          {recovery && <p>Enter your email, then select Forgot password to reset your password.</p>}
          {recovery
            ? <SignIn routing="hash" fallbackRedirectUrl={from} />
            : <SignIn path="/login" routing="path" fallbackRedirectUrl={from} />}
        </div>
      )}
    </Layout>
  );
}
