import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { Brand } from "../../components/ui";
import { usingApi } from "../../services/api";
import { restoreProfile, usePortal } from "../../stores/portal";
import { demoUser, mockAccount } from "../../services/account";
export default function Auth() {
  const { pathname, state } = useLocation();
  const active = usePortal((s) => s.active);
  const login = usePortal((s) => s.login);
  const signup = pathname === "/signup";
  const forgot = pathname === "/forgot-password";
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [policy, setPolicy] = useState<"terms" | "privacy">();
  if(usingApi && forgot)return <Navigate to="/login" state={state} replace/>;
  if (active)
    return (
      <Navigate
        to={
          typeof state?.from === "string" &&
          state.from.startsWith("/") &&
          !state.from.startsWith("//") &&
          !state.from.includes("\\")
            ? state.from
            : "/"
        }
        replace
      />
    );
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const email = String(data.get("email"));
    setBusy(true);
    setFeedback("");
    try {
      if (forgot) {
        await mockAccount.reset(email);
        setFeedback("Mock reset requested. No email was sent.");
      } else {
        const user = signup
          ? await mockAccount.signUp(String(data.get("name")),email,String(data.get("password")))
          : await mockAccount.signIn(email,String(data.get("password")));
        if(usingApi)await restoreProfile();
        else login(user);
      }
    } catch (e) {
      setFeedback(e instanceof Error ? e.message : "Unable to continue.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-layout">
      <section className="auth-intro">
        <Brand />
        <div>
          <p className="eyebrow">THE JEE MAIN STUDY WORKSPACE</p>
          <h1>
            A clearer way
            <br />
            to prepare.
          </h1>
          <p>
            Work through previous-year questions, review your mistakes and plan
            your next practice session.
          </p>
        </div>
        <small>Rankbit by Pedagon Labs</small>
      </section>
      <section className="auth-main">
        <div className="auth-card">
          <h1>
            {forgot
              ? "Reset password"
              : signup
                ? "Create your account"
                : "Welcome back"}
          </h1>
          <p>
            {forgot
              ? "Enter your email to try the development reset flow."
              : signup
                ? "Activate a free 24-hour trial from your student workspace."
                : "Sign in to your Rankbit study workspace."}
          </p>
          {!usingApi && !forgot && (
            <>
              <button
                className="button secondary wide"
                onClick={() => {
                  if (
                    signup &&
                    !document.querySelector<HTMLInputElement>("#consent")
                      ?.checked
                  ) {
                    setFeedback(
                      "Accept the terms and privacy notice to continue.",
                    );
                    return;
                  }
                  login(mockAccount.google());
                }}
              >
                <b className="google">G</b> Continue with Google{" "}
                <small>(mock)</small>
              </button>
              <div className="auth-divider">or use email</div>
            </>
          )}
          <form key={pathname} className="stack" onSubmit={onSubmit}>
            {signup && (
              <label>
                Name
                <input name="name" required autoComplete="name" />
              </label>
            )}
            <label>
              Email
              <input name="email" type="email" required autoComplete="email" />
            </label>
            {!forgot && (
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  minLength={usingApi && signup ? 10 : usingApi ? 1 : 6}
                  maxLength={128}
                  required
                  autoComplete={signup ? "new-password" : "current-password"}
                />
              </label>
            )}
            {signup && (
              <label className="consent">
                <input id="consent" type="checkbox" required />
                <span>
                  I accept the{" "}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setPolicy("terms")}
                  >
                    {usingApi ? "pilot terms" : "mock terms"}
                  </button>{" "}
                  and{" "}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setPolicy("privacy")}
                  >
                    privacy notice
                  </button>
                  .
                </span>
              </label>
            )}
            {policy && (
              <div className="notice">
                {policy === "terms"
                  ? usingApi ? "The pilot provides access to practice assessments and reports." : "This development workspace uses representative practice material."
                  : usingApi ? "Rankbit stores your account details and study activity to provide the portal." : "Mock account metadata and activity are stored in this browser."}{" "}
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setPolicy(undefined)}
                >
                  Close
                </button>
              </div>
            )}
            {!usingApi && !signup && !forgot && (
              <Link
                to="/forgot-password"
                state={state}
                onClick={() => setFeedback("")}
              >
                Forgot password?
              </Link>
            )}
            {feedback && (
              <p role="status" className="notice">
                {feedback}
              </p>
            )}
            <button className="button primary wide" disabled={busy}>
              {forgot ? "Request reset" : signup ? "Create account" : "Sign in"}
            </button>
          </form>
          {!usingApi && !forgot && (
            <button
              className="button secondary wide demo"
              onClick={() => login(demoUser())}
            >
              Explore with demo account
            </button>
          )}
          <p>
            {signup || forgot ? (
              <Link to="/login" state={state} onClick={() => setFeedback("")}>
                Back to sign in
              </Link>
            ) : (
              <>
                New to Rankbit?{" "}
                <Link
                  to="/signup"
                  state={state}
                  onClick={() => setFeedback("")}
                >
                  Create an account
                </Link>
              </>
            )}
          </p>
          {!usingApi && <small>Development workspace · Mock accounts</small>}
        </div>
      </section>
    </main>
  );
}
