import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Bookmark } from "lucide-react";
import {
  Empty,
  dateLabel,
  duration,
} from "../../components/ui";
import {
  QuestionContent,
  answerLabel,
  RichContent,
  AnswerKey,
  Explanation,
} from "../../components/assessment/QuestionContent";
import { QuestionOptions } from "../../components/assessment/QuestionOptions";
import { QuestionSkeleton } from "../../components/assessment/QuestionSkeleton";
import { usePortal, useProfile } from "../../stores/portal";
import { chapterOf, subjectOf, useChapters, usePapers } from "../../hooks/data";
import { subjects, type Attempt, type Result, type Subject } from "../../types";
import { groupPerformance, summarize } from "../assessment/engine";
import { canStudy } from "../subscriptions/access";
import { loadReview } from "../../services/catalogue";
import { OutcomeLegend, outcomeLabels, outcomes, outcomeSymbols, PerformanceChart } from "./PerformanceChart";
import "../../styles/study.css";
type Group = ReturnType<typeof groupPerformance>[number];
export function PerformanceTable({
  groups,
  chapter = false,
}: {
  groups: Group[];
  chapter?: boolean;
}) {
  return groups.length ? (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>{chapter ? "Chapter" : "Subject"}</th>
            <th>Marks</th>
            <th>Attempted</th>
            <th>Correct</th>
            <th>Incorrect</th>
            <th>Accuracy</th>
            <th>Time</th>
            {chapter && <th>Revision</th>}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.name}>
              <td>{g.name}</td>
              <td>{g.marks}</td>
              <td>{g.attempted}</td>
              <td>{g.correct}</td>
              <td>{g.incorrect}</td>
              <td>{g.graded ? g.accuracy + "%" : "—"}</td>
              <td>{duration(g.ms)}</td>
              {chapter && (
                <td>
                  {g.attempted
                    ? g.incorrect
                      ? "Review missed questions"
                      : "Keep practising"
                    : "Try this chapter"}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty>No mapped question activity yet.</Empty>
  );
}


export default function Report() {
  const { id } = useParams();
  const profile = useProfile()!;
  const attempt = profile.attempts.find(item => item.id === id);
  return attempt?.result
    ? <AssessmentReport key={attempt.id} attempt={attempt} result={attempt.result} />
    : <Empty>Report unavailable. <Link to="/history">See test history</Link></Empty>;
}

function AssessmentReport({ attempt, result }: { attempt: Attempt; result: Result }) {
  const profile = useProfile()!;
  const { data: chapters = [] } = useChapters();
  const { data: papers = [] } = usePapers();
  const navigate = useNavigate();
  const start = usePortal(s => s.start);
  const bookmark = usePortal(s => s.bookmark);
  const client = useQueryClient();
  const [subject, setSubject] = useState<Subject | "">("");
  const [chapter, setChapter] = useState("");
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const workspace = useRef<HTMLElement>(null);
  const questionHeading = useRef<HTMLHeadingElement>(null);
  const { rows, marks, maximum } = result;
  const numbers = new Map(attempt.config.ids.map((id, index) => [id, index + 1]));
  const paper = attempt.config.source === "paper" ? papers.find(p => p.id === attempt.config.sourceId) : undefined;
  const stats = summarize(rows);
  const bonus = rows.filter(row => row.outcome === "dropped");
  const chapterNames = new Map(chapters.map(c => [c.id, c.name]));
  const groups = subjects.map(name => ({ name, rows: rows.filter(row => subjectOf(row.id) === name) }));
  const review = rows.filter(row =>
    (!subject || subject === subjectOf(row.id)) &&
    (!chapter || chapter === chapterOf(row.id)) &&
    (!status || (status === "marked" ? attempt.responses[row.id]?.review : row.outcome === status)));
  const index = Math.max(0, review.findIndex(row => row.id === selected));
  const current = review[index];
  const previous = review[index - 1]?.id;
  const next = review[index + 1]?.id;
  const owner = profile.user.id;
  const finishedAttempt = attempt.id;

  useEffect(() => {
    for (const id of [next, previous]) {
      if (id) void client.prefetchQuery(reportQuestion(owner, finishedAttempt, id));
    }
  }, [client, owner, finishedAttempt, current?.id, next, previous]);

  function filter(targetSubject: Subject | "", targetChapter = "", outcome = "", question = "", jump = false) {
    setSubject(targetSubject);
    setChapter(targetChapter);
    setStatus(outcome);
    setSelected(question);
    if (jump) workspace.current?.focus();
  }

  return (
    <div className="study-layout">
      <header className="study-report-header">
        <div><span className="eyebrow">Assessment report</span><h1>{attempt.config.title}</h1>
          <p>{paper && <>{dateLabel(paper.date)} · Session {paper.session} · Shift {paper.shift} · </>}
            Completed {dateLabel(attempt.finished!)}
          </p>
        </div>
        <button className="button primary" disabled={!canStudy(profile)} onClick={async () => {
          const id = await start(attempt.config);
          if (id) navigate("/assessment/" + id);
        }}>Reattempt</button>
      </header>
      <section aria-label="Performance overview" className="report-overview">
        <div className="report-charts">
          <PerformanceChart name="Overall performance" overall rows={rows} active={subject ? undefined : status}
            select={outcome => filter("", "", outcome)} />
          {groups.map(group => <PerformanceChart key={group.name} name={group.name} rows={group.rows}
            active={subject === group.name && !chapter ? status : undefined}
            select={outcome => filter(group.name, "", outcome)} />)}
          <OutcomeLegend />
        </div>
        <div className="report-metrics">
          {[
            ["Total score", marks + " / " + maximum],
            ["Accuracy", stats.graded ? stats.accuracy + "%" : "—"],
            ["Total time", duration(stats.ms)],
            ["Questions attempted", stats.attempted + " / " + rows.length],
          ].map(([label, value]) => <div className="panel stat" key={label}><small>{label}</small><strong>{value}</strong></div>)}
          {(bonus.length > 0 || stats.pending > 0) && <div className="notice report-note">
            {bonus.length > 0 && <p>{bonus.reduce((sum, row) => sum + row.marks, 0)} bonus marks across {bonus.length} questions.</p>}
            {stats.pending > 0 && <p>{stats.pending} ungraded questions are excluded from scoring and accuracy.</p>}
          </div>}
        </div>
      </section>
      <details className="panel study-disclosure">
        <summary>Chapter-wise analysis</summary>
        {groups.map(group => {
          const summary = summarize(group.rows);
          const chapterGroups = groupPerformance(group.rows, chapterOf);
          return <details className="study-disclosure" name="report-chapters" key={group.name}>
            <summary>{group.name} <small>{summary.marks} marks · {summary.attempted}/{group.rows.length} attempted · {duration(summary.ms)}</small></summary>
            {chapterGroups.length ? <ul className="study-list">
              {chapterGroups.map(g => <li key={g.name} className="panel">
                <button className="text-button" onClick={() => filter(group.name, g.name, "", "", true)}>{chapterNames.get(g.name) ?? "Chapter unavailable"}</button>
                <p>{g.marks} marks · {g.attempted} attempted · {g.correct} correct · {g.incorrect} incorrect · {g.graded ? g.accuracy + "% accuracy" : "No accuracy yet"} · {duration(g.ms)}</p>
                <small>{g.incorrect ? "Review missed questions" : g.attempted ? "Keep practising" : "Try this chapter"}</small>
              </li>)}
            </ul> : <Empty>No mapped chapters in this attempt.</Empty>}
          </details>;
        })}
      </details>
      <details className="panel study-disclosure">
        <summary>Time analysis</summary>
        <div className="grid two">
          <div><h3>Subject distribution</h3>{groups.map(group => {
            const time = summarize(group.rows).ms;
            return <div className="time-row" key={group.name}>
              {group.name} · {duration(time)}<progress value={time} max={stats.ms || 1} aria-label={group.name + " time"} />
            </div>;
          })}</div>
          <div>{["Slowest questions", "Incorrect answers over one minute"].map((title, i) => {
            const byTime = [...rows].sort((a,b) => b.ms-a.ms);
            const timedRows = i ? byTime.filter(row => row.outcome === "incorrect" && row.ms >= 60000) : byTime.slice(0, 3);
            return <div key={title}><h3>{title}</h3>{timedRows.length ? timedRows.map(row =>
              <p key={row.id}><button className="text-button" onClick={() => filter("", "", "", row.id, true)}>
                Question {numbers.get(row.id)}</button> · {duration(row.ms)}</p>) : <p>None in this attempt.</p>}</div>;
          })}</div>
        </div>
      </details>
      <section className="panel report-workspace" ref={workspace} tabIndex={-1} aria-labelledby="question-review-heading">
        <div className="panel-title"><h2 id="question-review-heading">Question review</h2></div>
        <button className="button secondary report-palette-toggle" aria-expanded={paletteOpen} aria-controls="report-palette"
          onClick={() => setPaletteOpen(open => !open)}>Question palette · {review.length} matching</button>
        <div className="report-review-grid">
          <aside id="report-palette" className={"report-review-palette" + (paletteOpen ? " is-open" : "")}>
            <div className="filters">
              <label>Subject<select value={subject} onChange={event => filter(event.target.value as Subject | "", "", status)}>
                <option value="">All subjects</option>{subjects.map(name => <option key={name}>{name}</option>)}
              </select></label>
              <label>Outcome<select value={status} onChange={event => filter(subject, chapter, event.target.value)}>
                <option value="">All questions</option>{outcomes.map(outcome => <option key={outcome} value={outcome}>{outcomeLabels[outcome]}</option>)}
                <option value="marked">Marked for review</option>
              </select></label>
              <label>Chapter<select value={chapter} onChange={event => filter(subject, event.target.value, status)}>
                <option value="">All chapters</option>{chapters.filter(c => (!subject || subject === c.subject) &&
                  rows.some(row => chapterOf(row.id) === c.id)).map(c => <option value={c.id} key={c.id}>{c.name}</option>)}
              </select></label>
            </div>
            <div className="report-question-grid">{review.map(row => <button key={row.id}
              className={"study-outcome " + row.outcome} aria-current={current?.id === row.id ? "step" : undefined}
              aria-label={"Question " + numbers.get(row.id) + ", " + outcomeLabels[row.outcome]}
              onClick={() => {
                setSelected(row.id);
                setPaletteOpen(false);
                requestAnimationFrame(() => questionHeading.current?.focus());
              }}>
              {numbers.get(row.id)} <span aria-hidden="true">{outcomeSymbols[row.outcome]}</span>
            </button>)}</div>
            <OutcomeLegend />
          </aside>
          {current ? <div className="study-question">
            <div className="row between wrap"><h3 tabIndex={-1} ref={questionHeading}>Question {numbers.get(current.id)}</h3>
              <div className="row">
                <span className={"study-outcome " + current.outcome}>{outcomeLabels[current.outcome]}</span>
                <button className="icon-button" aria-label="Bookmark question" aria-pressed={profile.bookmarks.includes(current.id)}
                  onClick={() => bookmark(current.id)}><Bookmark size={19} /></button>
              </div>
            </div>
            <ReportQuestion owner={owner} attempt={attempt} row={current} chapterNames={chapterNames} />
            <nav className="row between" aria-label="Review navigation">
              <button className="button secondary" disabled={!previous} onClick={() => previous && setSelected(previous)}>Previous</button>
              <button className="button secondary" disabled={!next} onClick={() => next && setSelected(next)}>Next</button>
            </nav>
          </div> : <Empty>No questions match your filters.</Empty>}
        </div>
      </section>
    </div>
  );
}

const reportQuestion = (owner: string, attempt: string, id: string) => ({
  queryKey: ["report-question", owner, attempt, id],
  queryFn: () => loadReview(id, attempt),
  staleTime: 60_000,
  gcTime: 120_000,
});

function ReportQuestion({ owner, attempt, row, chapterNames }: {
  owner: string; attempt: Attempt; row: Result["rows"][number]; chapterNames: Map<string, string>;
}) {
  const query = useQuery(reportQuestion(owner, attempt.id, row.id));
  const q = query.data;
  const submitted = attempt.responses[row.id]?.value;
  if (!q) return query.isError
    ? <p role="alert">Could not load this question. <button className="text-button" onClick={() => void query.refetch()}>Retry</button></p>
    : <QuestionSkeleton />;
  const ungraded = row.outcome === "pending" || row.outcome === "dropped";
  const accepted = row.acceptedAnswersUsed ?? q.acceptedAnswers ?? (q.answer ? [q.answer] : []);
  return <>
    <p className="eyebrow">{q.subject} · {chapterNames.get(q.chapter ?? "") ?? "Chapter unavailable"}</p>
    <QuestionContent question={q} />
    <QuestionOptions question={q} value={submitted} accepted={ungraded ? undefined : accepted} incorrect={row.outcome === "incorrect"} />
    <dl className="study-answer-summary">
      <div><dt>Your answer</dt><dd>{answerLabel(q, submitted)}</dd></div>
      <div><dt>{row.outcome === "pending" ? "Grading status" : "Accepted answer"}</dt><dd>
        {row.outcome === "pending" ? "Answer key pending" : row.outcome === "dropped" ? "Dropped by NTA" :
          accepted.length ? accepted.map(key => answerLabel(q, key)).join(" or ") : "Answer key unavailable"}
      </dd></div>
      <div><dt>Marks</dt><dd>{row.outcome === "pending" ? "Ungraded" : (row.marks > 0 ? "+" : "") + row.marks}</dd></div>
      <div><dt>Time spent</dt><dd>{duration(row.ms)}</dd></div>
    </dl>
    <section className="study-explanation"><h4>Explanation</h4><Explanation question={q} /></section>
  </>;
}
