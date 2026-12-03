import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Bookmark } from "lucide-react";
import {
  Empty,
  Head,
  dateLabel,
  duration,
  PanelTitle,
} from "../../components/ui";
import {
  QuestionContent,
  answerLabel,
  RichContent,
  AnswerKey,
  Explanation,
} from "../../components/assessment/QuestionContent";
import { ReviewContent } from "../../components/assessment/ReviewContent";
import { questionById } from "../../services/catalogue";
import { usePortal, useProfile } from "../../stores/portal";
import { chapterOf, subjectOf, useChapters } from "../../hooks/data";
import { subjects } from "../../types";
import { groupPerformance, summarize, wasAnswered } from "../assessment/engine";
import { canStudy } from "../subscriptions/access";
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
  const { data: chapters = [] } = useChapters();
  const navigate = useNavigate();
  const start = usePortal((s) => s.start);
  const bookmark = usePortal((s) => s.bookmark);
  const [status, setStatus] = useState("");
  const [subject, setSubject] = useState("");
  const [chapter, setChapter] = useState("");
  const [limit, setLimit] = useState(8);
  const attempt = profile.attempts.find((a) => a.id === id);
  if (!attempt?.result)
    return (
      <Empty>
        Report unavailable. <Link to="/history">See test history</Link>
      </Empty>
    );
  const { rows, marks, maximum } = attempt.result;
  const stats = summarize(rows);
  const bonusMarks = rows.filter(row => row.outcome === "dropped").reduce((sum,row) => sum + row.marks, 0);
  const isSourceKey = (row: typeof rows[number]) => row.outcome !== "pending" &&
    (row.answerVerification ?? questionById.get(row.id)?.answerVerification) === "source";
  const sourceKeys = rows.filter(isSourceKey).length;

  const getChapter = (id: string) => chapters.find((c) => c.id === id)?.name;
  const subjectGroups = groupPerformance(rows, subjectOf);
  const chapterGroups = groupPerformance(rows, (id) =>
    getChapter(chapterOf(id) ?? ""),
  );
  const review = rows.filter(
    (r) =>
      (!status ||
        (status === "marked"
          ? attempt.responses[r.id]?.review
          : status === "unattempted"
            ? !wasAnswered(r)
            : r.outcome === status)) &&
      (!subject || subjectOf(r.id) === subject) &&
      (!chapter || chapterOf(r.id) === chapter),
  );
  const byTime = [...rows].sort((a, b) => b.ms - a.ms);
  const slowWrong = byTime.filter(
    (r) => r.outcome === "incorrect" && r.ms >= 60000,
  );
  const jump = (id: string) => {
    setStatus("");
    setSubject("");
    setChapter("");
    setLimit(Math.max(8, rows.findIndex((row) => row.id === id) + 1));
    requestAnimationFrame(() =>
      document
        .getElementById("review-" + id)
        ?.scrollIntoView({ block: "start" }),
    );
  };
  return (
    <>
      <Head
        label="ASSESSMENT REPORT"
        title={attempt.config.title}
        description={"Completed " + dateLabel(attempt.finished!)}
        action={
          <button
            className="button primary"
            disabled={!canStudy(profile)}
            onClick={async () => {const id=await start(attempt.config);if(id)navigate("/assessment/"+id);}}
          >
            Reattempt
          </button>
        }
      />
      {sourceKeys > 0 && <p className="notice">Source keys awaiting official verification: {sourceKeys}. These questions are included in the scoring maximum.</p>}
      {stats.pending > 0 && <p className="notice">Excluded pending questions: {stats.pending}. They do not affect marks, the maximum, or accuracy.</p>}
      <div className="grid stats report-stats">
        {[
          ["Marks earned / maximum used", marks + " / " + maximum],
          ["Bonus marks", bonusMarks > 0 ? "+" + bonusMarks : "0"],
          ["Pending questions", stats.pending],
          ["Correct", stats.correct],
          ["Incorrect", stats.incorrect],
          ["Unattempted", stats.unattempted],
          ["Accuracy", stats.graded ? stats.accuracy + "%" : "—"],
          ["Time taken", duration(stats.ms)],
        ].map(([label, value]) => (
          <div className="panel stat" key={label}>
            <small>{label}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <section className="panel">
        <PanelTitle title="Subject performance" />
        <PerformanceTable groups={subjectGroups} />
      </section>
      <section className="panel">
        <PanelTitle title="Chapter analysis" />
        <PerformanceTable groups={chapterGroups} chapter />
      </section>
      <section className="panel">
        <PanelTitle title="Time analysis" />
        <div className="grid two">
          <div>
            <h3>Subject distribution</h3>
            {subjectGroups.map((g) => (
              <div key={g.name} className="time-row">
                <span>
                  {g.name} · {duration(g.ms)}
                </span>
                <progress
                  value={g.ms}
                  max={stats.ms || 1}
                  aria-label={g.name + " time"}
                />
              </div>
            ))}
          </div>
          <div>
            <h3>Slowest questions</h3>
            {byTime.slice(0, 3).map((r) => (
              <p key={r.id}>
                <button className="text-button" onClick={() => jump(r.id)}>
                  Question {attempt.config.ids.indexOf(r.id) + 1}
                </button>{" "}
                · {duration(r.ms)}
              </p>
            ))}
            <h3>Incorrect answers over one minute</h3>
            {slowWrong.length ? (
              slowWrong.map((r) => (
                <p key={r.id}>
                  <button className="text-button" onClick={() => jump(r.id)}>
                    Question {attempt.config.ids.indexOf(r.id) + 1}
                  </button>{" "}
                  · {duration(r.ms)}
                </p>
              ))
            ) : (
              <p>None in this attempt.</p>
            )}
          </div>
        </div>
      </section>
      <section className="panel">
        <PanelTitle title="Question review" />
        <div className="filters">
          <label>
            Outcome
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All questions</option>
              <option value="correct">Correct</option>
              <option value="incorrect">Incorrect</option>
              <option value="unattempted">Unattempted</option>
              <option value="pending">Ungraded</option>
              <option value="dropped">Dropped</option>
              <option value="marked">Marked for review</option>
            </select>
          </label>
          <label>
            Subject
            <select
              value={subject}
              onChange={(e) => {
                setSubject(e.target.value);
                setChapter("");
              }}
            >
              <option value="">All subjects</option>
              {subjects.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            Chapter
            <select
              value={chapter}
              onChange={(e) => setChapter(e.target.value)}
            >
              <option value="">All chapters</option>
              {chapters
                .filter((c) => !subject || c.subject === subject)
                .map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        {!review.length && <Empty>No questions match your filters.</Empty>}
        {review.slice(0, limit).map((r) => (
          <article id={"review-" + r.id} className="review-card" key={r.id}>
            <ReviewContent id={r.id} attempt={attempt.id}>
            {(q) => (<>
                <div className="row between">
                  <div>
                    <span className="eyebrow">
                      {q.subject} ·{" "}
                      {getChapter(q.chapter ?? "") ?? "Chapter unavailable"}
                    </span>
                    <h3>Question {attempt.config.ids.indexOf(r.id) + 1}</h3>
                  </div>
                  <div className="row">
                    <span className={"tag " + r.outcome}>
                      {r.outcome === "dropped" ? "Dropped · +" + r.marks : r.outcome === "pending" ? "Ungraded" : r.outcome}
                    </span>
                    {isSourceKey(r) && <span className="tag">Source key</span>}
                    <button
                      className={
                        "icon-button " +
                        (profile.bookmarks.includes(r.id) ? "selected" : "")
                      }
                      aria-label="Bookmark question"
                      aria-pressed={profile.bookmarks.includes(r.id)}
                      onClick={() => bookmark(r.id)}
                    >
                      <Bookmark size={19} />
                    </button>
                  </div>
                </div>
                <QuestionContent question={q} />
                {q.options && (
                  <ol type="A">
                    {q.options.map((option, index) => (
                      <li key={index}>
                        <RichContent html={option} />
                      </li>
                    ))}
                  </ol>
                )}
                <p>
                  <strong>Your answer</strong>{" "}
                  {answerLabel(q, attempt.responses[r.id]?.value)} ·{" "}
                  <strong>{r.acceptedAnswersUsed || r.outcome === "pending" || r.outcome === "dropped" ? "Answer used for scoring" : "Current answer key"}</strong>{" "}
                  {r.outcome === "pending" ? <span>Answer key pending</span> :
                    r.outcome === "dropped" ? <span>Dropped by NTA</span> :
                    r.acceptedAnswersUsed ? <span>{r.acceptedAnswersUsed.map(key => answerLabel(q,key)).join(" or ")}</span> :
                    <AnswerKey question={q} />}
                </p>
                <p>
                  {r.marks > 0 ? "+" : ""}
                  {r.marks} marks · {duration(r.ms)}
                </p>
                <div className="notice">
                  <Explanation question={q} />
                </div>
              </>
            )}
            </ReviewContent>
          </article>
        ))}
        {review.length > limit && (
          <button
            className="button secondary"
            onClick={() => setLimit((value) => value + 8)}
          >
            Show more questions ({review.length - limit} remaining)
          </button>
        )}
      </section>
    </>
  );
}
