import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Brand } from "../../components/ui";
import { completeOnboarding, usePortal, useProfile } from "../../stores/portal";
import "./onboarding.css";

const classes = [
  ["class-11", "Class 11"],
  ["class-12", "Class 12"],
  ["dropper", "Dropper"],
  ["other", "Other"],
] as const;

export default function Onboarding() {
  const profile = useProfile();
  if (!profile) return <Navigate to="/login" replace />;
  return <StudentSetup key={profile.user.id} initialName={profile.user.name} pending={!!profile.onboardingRequired} />;
}

function StudentSetup({ initialName, pending }: { initialName: string; pending: boolean }) {
  const [name, setName] = useState(initialName === "Student" ? "" : initialName);
  const [studentClass, setStudentClass] = useState("");
  const [classOther, setClassOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const logout = usePortal((s) => s.logout);
  if (!pending && !busy) return <Navigate to="/" replace />;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await completeOnboarding({
        name, studentClass, ...(studentClass === "other" && { classOther }),
      });
      navigate("/", { replace: true, state: { trialStarted: true } });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to save your account setup.");
      setBusy(false);
    }
  }
  return (
    <main className="onboarding">
      <header className="onboarding-header">
        <Brand />
        <button className="text-button" onClick={logout}>Sign out</button>
      </header>
      <section className="onboarding-card">
        <p className="eyebrow">Account setup</p>
        <h1>Let's get you started.</h1>
        <p>Tell us a little about yourself to set up your Rankbit experience.</p>
        <form className="stack" onSubmit={submit}>
          <label>Full name
            <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" maxLength={80} required />
          </label>
          <fieldset>
            <legend>Which class are you currently in?</legend>
            <div className="onboarding-options">
              {classes.map(([value, label]) => (
                <label key={value}>
                  <input type="radio" name="studentClass" value={value} checked={studentClass === value}
                    onChange={() => setStudentClass(value)} required />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          {studentClass === "other" && (
            <label>Please specify
              <input value={classOther} onChange={(event) => setClassOther(event.target.value)} maxLength={80} required />
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="button primary" disabled={busy}>{busy ? "Setting up your account…" : "Start my free trial"}</button>
          <small>24 hours of free access. No payment details required.</small>
        </form>
      </section>
    </main>
  );
}
