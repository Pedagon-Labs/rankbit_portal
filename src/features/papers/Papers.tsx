import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Clock3 } from "lucide-react";
import { dateLabel, Empty, Go, Head } from "../../components/ui";
import { usePapers, subjectOf } from "../../hooks/data";
import { usePortal, useProfile } from "../../stores/portal";
import { accessLabel, canStudy } from "../subscriptions/access";
import type { Paper } from "../../types";
import { usingLocalBank } from "../../services/catalogue";
export default function Papers() {
  const { id } = useParams();
  const { data, isPending, isError } = usePapers();
  const [year, setYear] = useState(2026);
  const [session, setSession] = useState("");
  const [shift, setShift] = useState("");
  const [date, setDate] = useState("");
  const [status, setStatus] = useState("");
  const attempts = useProfile()!.attempts;
  const state = (paper: Paper) => {
    const matching = attempts.filter((a) => a.config.sourceId === paper.id);
    return matching.some((a) => !a.finished)
      ? "In progress"
      : matching.length
        ? "Completed"
        : "Unattempted";
  };
  if (isPending) return <Empty>Loading catalogue…</Empty>;
  if (isError) return <Empty>Unable to load the paper catalogue.</Empty>;
  const paper = data.find((p) => p.id === id);
  if (id)
    return paper ? (
      <Details key={id} paper={paper} />
    ) : (
      <Empty>
        Paper unavailable. <Link to="/papers">Browse papers</Link>
      </Empty>
    );
  const byYear = data.filter((p) => p.date.startsWith(String(year)));
  const list = byYear.filter(
    (p) =>
      (!session || String(p.session) === session) &&
      (!shift || String(p.shift) === shift) &&
      (!date || p.date === date) &&
      (!status || status === state(p)),
  );
  return (
    <>
      <Head
        label="STUDY / PAPERS"
        title="Previous-year papers"
        description="Choose a paper and work through it under exam conditions or at your own pace."
      />
      <div className="tabs" aria-label="Paper year">
        {[...new Set(data.map((p) => Number(p.date.slice(0, 4))))]
          .sort((a, b) => b - a)
          .map((y) => (
            <button
              key={y}
              aria-pressed={year === y}
              onClick={() => {
                setYear(y);
                setDate("");
              }}
            >
              {y}
            </button>
          ))}
      </div>
      <div className="filters">
        <label>
          Session
          <select value={session} onChange={(e) => setSession(e.target.value)}>
            <option value="">All sessions</option>
            <option value="1">Session 1</option>
            <option value="2">Session 2</option>
          </select>
        </label>
        <label>
          Shift
          <select value={shift} onChange={(e) => setShift(e.target.value)}>
            <option value="">All shifts</option>
            <option value="1">Morning</option>
            <option value="2">Evening</option>
          </select>
        </label>
        <label>
          Exam date
          <select value={date} onChange={(e) => setDate(e.target.value)}>
            <option value="">All dates</option>
            {[...new Set(byYear.map((p) => p.date))].map((d) => (
              <option key={d} value={d}>
                {dateLabel(d)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Attempt status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {["Unattempted", "In progress", "Completed"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
      {!list.length ? (
        <Empty>No papers match these filters.</Empty>
      ) : (
        <div className="grid paper-grid">
          {list.map((p) => (
            <article className="panel paper" key={p.id}>
              <div className="row between wrap">
                <h2>{dateLabel(p.date)}</h2>
                <span className="tag">{state(p)}</span>
              </div>
              <p>
                Session {p.session} · {p.shift === 1 ? "Morning" : "Evening"}
              </p>
              <div className="row meta">
                <span>{p.questionIds.length} questions</span>
                <span>
                  <Clock3 size={15} /> {p.minutes} min
                </span>
              </div>
              <p className="muted">
                {[...new Set(p.questionIds.map(subjectOf))].join(" · ")}
              </p>
              <Go to={"/papers/" + p.id} secondary>
                {state(p) === "Completed" ? "Reattempt paper" : "View paper"}
              </Go>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
function Details({ paper }: { paper: Paper }) {
  const navigate = useNavigate();
  const profile = useProfile()!;
  const [timer, setTimer] = useState(profile.user.practiceTimer ?? false);
  const start = usePortal((s) => s.start);
  const title =
    "JEE Main · " + dateLabel(paper.date) + " · Shift " + paper.shift;
  const latest = profile.attempts.find(
    (a) => a.config.sourceId === paper.id && !a.finished,
  );
  const eligible = canStudy(profile);
  async function begin(mode: "exam" | "practice") {
    const id = await start({
      title,
      source: "paper",
      sourceId: paper.id,
      mode,
      ids: paper.questionIds,
      minutes: mode === "exam" || timer ? paper.minutes : undefined,
      marking: paper.marking,
    });
    if(id)navigate("/assessment/" + id);
  }
  return (
    <>
      <Link to="/papers">Previous-year papers</Link>
      <Head
        label={"SESSION " + paper.session}
        title={title}
        description={
          paper.questionIds.length +
          " questions · " +
          paper.minutes +
          " minutes · " +
          [...new Set(paper.questionIds.map(subjectOf))].join(", ")
        }
      />
      <div className="panel">
        <h2>Paper instructions</h2>
        <p>
          Unanswered questions are worth 0 marks. Your answers and review flags
          are saved as you work.
        </p>
        <p>
          MCQ {paper.marking.mcq.correct > 0 ? "+" : ""}
          {paper.marking.mcq.correct} / {paper.marking.mcq.incorrect} ·
          Numerical +{paper.marking.numerical.correct} /{" "}
          {paper.marking.numerical.incorrect} ·{" "}
          {usingLocalBank
            ? "Enter the format requested by each question."
            : paper.marking.numerical.integer
              ? "Integer answers"
              : "Decimals accepted"}
        </p>
      </div>
      {usingLocalBank && (
        <div className="notice">
          This practice version uses a {paper.minutes}-minute exam timer and
          includes every supplied question.{" "}
          {paper.pendingCount
            ? paper.pendingCount +
              " questions are available to answer and are excluded from scoring until their keys can be graded. "
            : ""}
          Scores use the supplied marking data.
        </div>
      )}
      {latest && (
        <div className="notice row between">
          An attempt is in progress.{" "}
          <Go to={"/assessment/" + latest.id}>Resume</Go>
        </div>
      )}
      {!eligible && (
        <p className="notice">
          {accessLabel(profile.subscription, Date.now())}.{" "}
          <Link to="/subscription">Activate trial or manage access</Link> to
          start.
        </p>
      )}
      <div className="grid two">
        <article className="panel">
          <h2>Exam mode</h2>
          <p>
            Work against the clock. Answers and explanations become available on
            submission.
          </p>
          <button
            className="button primary"
            disabled={!eligible}
            onClick={() => begin("exam")}
          >
            Start exam
          </button>
        </article>
        <article className="panel">
          <h2>Practice mode</h2>
          <p>
            Move between questions freely and check your answer when you’re
            ready.
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={timer}
              onChange={(e) => setTimer(e.target.checked)}
            />{" "}
            Use a timer
          </label>
          <button
            className="button secondary"
            disabled={!eligible}
            onClick={() => begin("practice")}
          >
            Start practice
          </button>
        </article>
      </div>
    </>
  );
}
