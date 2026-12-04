import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Clock3 } from "lucide-react";
import { Head } from "../../components/ui";
import { api, usingApi } from "../../services/api";
import { saveProfile, usePortal, useProfile } from "../../stores/portal";
import Checkout from "../subscriptions/Checkout";
import { ManageClerkAccount } from "../authentication/ClerkSession";
import { access, accessLabel, useNow } from "../subscriptions/access";
export default function Account({
  page,
}: {
  page: "settings" | "subscription" | "support";
}) {
  if (page === "subscription") return <SubscriptionPage />;
  if (page === "support") return <Support />;
  return <Settings />;
}
function Settings() {
  const profile = useProfile()!;
  const now = useNow();
  const { user } = profile;
  const { theme, setTheme, logout } = usePortal();
  const [name, setName] = useState(user.name);
  const [target, setTarget] = useState(user.target);
  const [timer, setTimer] = useState(user.practiceTimer ?? false);
  const [message, setMessage] = useState("");
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setMessage("Enter your name.");
      return;
    }
    try {
      await saveProfile({
        ...user,
        name: name.trim(),
        target,
        practiceTimer: timer,
      });
      setMessage("Settings saved.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Unable to save settings.",
      );
    }
  }
  return (
    <>
      <Head
        label="ACCOUNT"
        title="Settings"
        description="Manage your student profile and study preferences."
      />
      <div className="grid two">
        <form className="panel stack" onSubmit={save}>
          <h2>Student profile</h2>
          <label>
            Name
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            Email
            <input value={user.email} readOnly />
          </label>
          <label>
            Target examination session
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              <option>January session</option>
              <option>April session</option>
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={timer}
              onChange={(e) => setTimer(e.target.checked)}
            />
            Use a timer by default in the practice builder
          </label>
          <button className="button primary">Save settings</button>
          {message && <p role="status">{message}</p>}
        </form>
        <section className="panel">
          <h2>Appearance and account</h2>
          <label>
            Theme
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value as typeof theme)}
            >
              <option value="light">Light</option>
              <option value="dark">Dark</option>
              <option value="system">System</option>
            </select>
          </label>
          <p>
            <Link to="/subscription">
              {accessLabel(profile.subscription, now)} · Manage
              subscription
            </Link>
          </p>
          <p>
            <Link to="/support">Support and feedback</Link>
          </p>
          {usingApi && <ManageClerkAccount />}
          <button className="button secondary" onClick={logout}>
            Log out
          </button>
        </section>
      </div>
    </>
  );
}
function SubscriptionPage() {
  const profile = useProfile()!;
  const save = usePortal((s) => s.subscription);
  const now = useNow(1000);
  return (
    <>
      <Head
        label="ACCOUNT"
        title="My subscription"
        description="Manage your trial and explore access options."
      />
      <section className="panel row between wrap">
        <div className="checkout-trial-copy">
          <span className="checkout-icon">
            <Clock3 size={17} aria-hidden="true" />
          </span>
          <div>
            <h2>{accessLabel(profile.subscription, now)}</h2>
            {!profile.subscription && (
              <p>24 hours of practice from activation.</p>
            )}
          </div>
        </div>
        {!profile.subscription && (
          <button
            className="button primary"
            onClick={() =>
              save({ plan: "trial", expiry: Date.now() + access.trialMs })
            }
          >
            Activate 24-hour trial
          </button>
        )}
      </section>
      <Checkout />
    </>
  );
}
function Support() {
  const [message, setMessage] = useState("");
  const [feedbackStatus, setFeedbackStatus] = useState("");
  return (
    <>
      <Head
        label="ACCOUNT"
        title="Help and support"
        description="Find answers about your assessments or leave local feedback."
      />
      <div className="grid two">
        <section className="panel">
          <h2>Common questions</h2>
          <details>
            <summary>Can I resume an unfinished assessment?</summary>
            <p>
              Open Test history and choose Resume. The deadline keeps running on
              timed assessments.
            </p>
          </details>
          <details>
            <summary>Where are solutions available?</summary>
            <p>
              Check an answer in practice mode or open Question review after
              submitting an assessment.
            </p>
          </details>
        </section>
        <form
          className="panel stack"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              if (usingApi) {
                await api("/api/feedback", "POST", { message: message.trim() });
                setMessage("");
                setFeedbackStatus("Feedback submitted.");
                return;
              }
              const previous: unknown = JSON.parse(
                localStorage.getItem("rankbit-feedback") ?? "[]",
              );
              const messages = Array.isArray(previous)
                ? previous.filter((value) => typeof value === "string")
                : [];
              localStorage.setItem(
                "rankbit-feedback",
                JSON.stringify([...messages, message.trim()]),
              );
              setMessage("");
              setFeedbackStatus("Feedback saved on this device.");
            } catch {
              setFeedbackStatus(
                "Could not save feedback on this device. Your message is still here.",
              );
            }
          }}
        >
          <h2>Feedback</h2>
          <label>
            Your feedback
            <textarea
              required
              value={message}
              onChange={(e) => {
                setMessage(e.target.value);
                setFeedbackStatus("");
              }}
            />
          </label>
          <button className="button primary" disabled={!message.trim()}>
            {usingApi ? "Send feedback" : "Save local feedback"}
          </button>
          {feedbackStatus && <p role="status">{feedbackStatus}</p>}
        </form>
      </div>
    </>
  );
}
