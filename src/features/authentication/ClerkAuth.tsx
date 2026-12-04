import { SignIn, SignUp } from "@clerk/react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { BookOpen, ChartNoAxesCombined, CircleCheck } from "lucide-react";
import { Brand } from "../../components/ui";
import { api } from "../../services/api";
import { restoreProfile, usePortal, useProfile } from "../../stores/portal";
import "./clerk-auth.css";

const authAppearance = {
  variables: {
    colorPrimary: "#f3bb50",
    colorPrimaryForeground: "#18140e",
    colorBackground: "#202021",
    colorForeground: "#f7f3ea",
    colorMuted: "#282829",
    colorMutedForeground: "#beb9af",
    colorInput: "#181819",
    colorInputForeground: "#f7f3ea",
    colorBorder: "#454342",
    colorRing: "#f3bb50",
    colorDanger: "#ffa199",
    borderRadius: "0.65rem",
    fontSize: "0.9375rem",
  },
  elements: {
    rootBox: "rb-auth-clerk-root",
    cardBox: "rb-auth-clerk-box",
    card: "rb-auth-clerk-card",
    footer: "rb-auth-clerk-footer",
    headerTitle: "rb-auth-clerk-title",
    headerSubtitle: "rb-auth-clerk-subtitle",
    socialButtonsBlockButton: "rb-auth-clerk-google",
    formFieldInput: "rb-auth-clerk-input",
    otpCodeFieldInput: "rb-auth-clerk-input",
    formButtonPrimary: "rb-auth-clerk-submit",
    footerActionLink: "rb-auth-clerk-link",
  },
};

const features = [
  { Icon: BookOpen, label: "Previous-year JEE Main papers" },
  { Icon: CircleCheck, label: "Chapter-wise practice" },
  { Icon: ChartNoAxesCombined, label: "Performance insights" },
];

function Layout({ children }: { children: ReactNode }) {
  return (
    <main className="rb-auth">
      <aside className="rb-auth-branding" aria-label="About Rankbit">
        <Brand />
        <div className="rb-auth-branding-copy">
          <h2>Prepare for <span>JEE Main.</span></h2>
          <p>Practise past papers, review mistakes, and track your progress in one workspace.</p>
          <ul>
            {features.map(({ Icon, label }) => (
              <li key={label}><Icon aria-hidden="true" size={18} />{label}</li>
            ))}
          </ul>
        </div>
      </aside>
      <section className="rb-auth-main" aria-label="Rankbit authentication">
        <div className="rb-auth-form">
          <div className="rb-auth-mobile-brand"><Brand /></div>
          {children}
        </div>
      </section>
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
        <div className="rb-auth-link-card">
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
        <SignUp path="/signup" routing="path" fallbackRedirectUrl={from} appearance={authAppearance} />
      ) : (
        <div>
          {recovery && <p className="rb-auth-recovery-help">Enter your email, then select Forgot password to reset your password.</p>}
          {recovery
            ? <SignIn routing="hash" fallbackRedirectUrl={from} appearance={authAppearance} />
            : <SignIn path="/login" routing="path" fallbackRedirectUrl={from} appearance={authAppearance} />}
        </div>
      )}
    </Layout>
  );
}
