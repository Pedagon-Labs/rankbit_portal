import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { Brand } from "../../components/ui";
import { usePortal } from "../../stores/portal";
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
      } else
        login(
          signup
            ? await mockAccount.signUp(
                String(data.get("name")),
                email,
                String(data.get("password")),
              )
            : await mockAccount.signIn(email, String(data.get("password"))),
        );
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
          {!forgot && (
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
                  minLength={6}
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
                    mock terms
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
                  ? "This development workspace uses representative practice material."
                  : "Mock account metadata and activity are stored in this browser."}{" "}
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setPolicy(undefined)}
                >
                  Close
                </button>
              </div>
            )}
            {!signup && !forgot && (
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
          {!forgot && (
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
          <small>
            Development workspace · Mock accounts
          </small>
        </div>
      </section>
    </main>
  );
}
