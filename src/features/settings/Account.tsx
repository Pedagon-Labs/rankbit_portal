import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Head } from "../../components/ui";
import { api, usingApi } from "../../services/api";
import { saveProfile, usePortal, useProfile } from "../../stores/portal";
import type { Subscription } from "../../types";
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
    try{
      await saveProfile({ ...user, name: name.trim(), target, practiceTimer: timer });
      setMessage("Settings saved.");
    }catch(error){setMessage(error instanceof Error?error.message:"Unable to save settings.");}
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
              {accessLabel(profile.subscription, Date.now())} · Manage
              subscription
            </Link>
          </p>
          <p>
            <Link to="/support">Support and feedback</Link>
          </p>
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
  const runCheckout = usePortal((s) => s.checkout);
  const payment = profile.checkoutStatus ?? profile.subscription?.payment;
  const legacyFailure = profile.subscription?.payment === "failed" || profile.subscription?.payment === "pending";
  const now = useNow(1000);
  const [plan, setPlan] = useState<Subscription["plan"]>("seasonal");
  const [status, setStatus] = useState<Subscription["payment"]>("success");
  const [expired, setExpired] = useState(false);
  const [checkout, setCheckout] = useState(false);
  const showCheckout = (p: Subscription["plan"]) => {
    setPlan(p);
    setStatus("success");
    setExpired(false);
    setCheckout(true);
  };
  return (
    <>
      <Head
        label="ACCOUNT"
        title="My subscription"
        description="Manage your trial and explore access options."
      />
      <section className="panel row between wrap">
        <div>
          <h2>{accessLabel(legacyFailure ? undefined : profile.subscription, now)}</h2>
          <p>
            The free trial runs for 24 hours from activation.
          </p>
        </div>
        {(!profile.subscription || legacyFailure) && (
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
      {payment && <div className="notice" role="status"><h2>{payment === "failed" ? "Payment failed" : payment === "pending" ? "Payment pending" : "Mock payment successful"}</h2></div>}
      <div className="grid three">
        {access.plans.map((p) => (
          <article className="panel" key={p.id}>
            <h2>{p.title}</h2>
            <p className="price">
              {"original" in p && access.promotion && <del>₹{p.original}</del>}{" "}
              ₹{"original" in p && !access.promotion ? p.original : p.price}
              {p.id === "institution" && <small> / seat</small>}
            </p>
            <p>{p.detail}</p>
            {usingApi && p.id==="institution" ? <Link className="button secondary" to="/support">Contact support</Link> :
            <button className="button secondary" onClick={() => showCheckout(p.id)}>
              {p.id === "institution" ? "Simulate membership" : "Mock checkout"}
            </button>}
          </article>
        ))}
      </div>
      {checkout && (
        <section className="panel">
          <h2>
            {plan === "institution"
              ? "Mock institution membership"
              : "Mock checkout"}
          </h2>
          <p>
            {usingApi ? "This checkout is simulated. It does not charge or unlock access." : "This simulator changes access on this browser. No payment information is collected."}
          </p>
          <div className="filters">
            {plan !== "institution" && (
              <label>
                Payment result
                <select
                  value={status}
                  onChange={(e) =>
                    setStatus(e.target.value as Subscription["payment"])
                  }
                >
                  <option value="success">Successful</option>
                  <option value="pending">Pending</option>
                  <option value="failed">Failed</option>
                </select>
              </label>
            )}
            {!usingApi && <label className="check">
              <input type="checkbox" checked={expired} onChange={(e)=>setExpired(e.target.checked)}/>
              Simulate expired access
            </label>}
          </div>
          <div className="row wrap">
            <button
              className="button primary"
              onClick={() => {
                runCheckout({
                  plan,
                  payment: plan === "institution" ? undefined : status,
                  expiry: Date.now() + (expired ? -1000 : access.mockPaidMs),
                });
                setCheckout(false);
              }}
            >
              Apply simulation
            </button>
            <button
              className="button secondary"
              onClick={() => setCheckout(false)}
            >
              Cancel
            </button>
          </div>
        </section>
      )}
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
              if(usingApi){
                await api("/api/feedback","POST",{message:message.trim()});
                setMessage("");
                setFeedbackStatus("Feedback submitted.");
                return;
              }
              const previous: unknown = JSON.parse(localStorage.getItem("rankbit-feedback") ?? "[]");
              const messages = Array.isArray(previous) ? previous.filter(value => typeof value === "string") : [];
              localStorage.setItem("rankbit-feedback", JSON.stringify([...messages, message.trim()]));
              setMessage("");
              setFeedbackStatus("Feedback saved on this device.");
            } catch {
              setFeedbackStatus("Could not save feedback on this device. Your message is still here.");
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
