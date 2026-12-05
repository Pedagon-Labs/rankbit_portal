import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { dateLabel, Empty, Head } from "../../components/ui";
import { rangeMatch, subjectOf } from "../../hooks/data";
import { submit, usePortal, useProfile } from "../../stores/portal";
import { subjects, type Attempt } from "../../types";
import { summarize } from "../assessment/engine";
import { canStudy } from "../subscriptions/access";
export function AttemptList({
  list,
  compact = false,
}: {
  list: Attempt[];
  compact?: boolean;
}) {
  const profile = useProfile()!;
  const navigate = useNavigate();
  const start = usePortal((s) => s.start);
  const [submitting, setSubmitting] = useState<string>();
  const [failed, setFailed] = useState<string>();
  async function finish(id: string) {
    setSubmitting(id);
    setFailed(undefined);
    try {
      await submit(id);
      navigate("/reports/" + id);
    } catch {
      setFailed(id);
    } finally {
      setSubmitting(undefined);
    }
  }
  if (!list.length) return <Empty>No assessments to show.</Empty>;
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Assessment</th>
            <th>Date</th>
            <th>Score</th>
            <th>Accuracy</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {list.map((a) => (
            <tr key={a.id}>
              <td>
                <strong>{a.config.title}</strong>
                <small>
                  {a.config.source === "paper"
                    ? "Previous-year paper"
                    : a.config.source === "custom"
                      ? "Custom test"
                      : "Chapter practice"}
                </small>
              </td>
              <td>{dateLabel(a.started)}</td>
              <td>
                {a.result ? a.result.marks + " / " + a.result.maximum : "—"}
              </td>
              <td>
                {a.result && summarize(a.result.rows).graded
                  ? summarize(a.result.rows).accuracy + "%"
                  : "—"}
              </td>
              <td>
                <span className="tag">
                  {a.finished ? "Completed" : "In progress"}
                </span>
              </td>
              <td>
                <div className="row wrap">
                  {a.finished ? (
                    <Link to={"/reports/" + a.id}>View report</Link>
                  ) : typeof a.deadline === "number" ? (
                    <button className="text-button" disabled={Boolean(submitting)} onClick={() => void finish(a.id)}>
                      {submitting === a.id ? "Submitting…" : "Submit and view report"}
                    </button>
                  ) : (
                    <Link to={"/assessment/" + a.id}>Resume</Link>
                  )}
                  {!compact && a.finished && canStudy(profile) && (
                    <button
                      className="text-button"
                      onClick={async () => {const id=await start(a.config);if(id)navigate("/assessment/"+id);}}
                    >
                      Reattempt
                    </button>
                  )}
                </div>
                {failed === a.id && <p role="alert">Could not submit this assessment. Try again.</p>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export default function History() {
  const [source, setSource] = useState("");
  const [state, setState] = useState("");
  const [subject, setSubject] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const attempts = useProfile()!.attempts;
  const list = attempts.filter(
    (a) =>
      (!source || a.config.source === source) &&
      (!state || Boolean(a.finished) === (state === "done")) &&
      (!subject || a.config.ids.some((id) => subjectOf(id) === subject)) &&
      rangeMatch(a.started, from, to),
  );
  return (
    <>
      <Head
        label="STUDY"
        title="Test history"
        description="Resume untimed practice, revisit a report or try a paper again."
      />
      <div className="filters">
        <label>
          Assessment type
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">All types</option>
            <option value="paper">Full papers</option>
            <option value="chapter">Chapter practice</option>
            <option value="custom">Custom tests</option>
          </select>
        </label>
        <label>
          Status
          <select value={state} onChange={(e) => setState(e.target.value)}>
            <option value="">All statuses</option>
            <option value="done">Completed</option>
            <option value="open">In progress</option>
          </select>
        </label>
        <label>
          Subject
          <select value={subject} onChange={(e) => setSubject(e.target.value)}>
            <option value="">All subjects</option>
            {subjects.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          From
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          To
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
      </div>
      <div className="panel">
        <AttemptList list={list} />
      </div>
    </>
  );
}
