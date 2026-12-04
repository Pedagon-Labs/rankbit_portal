import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Atom, FlaskConical, FunctionSquare } from "lucide-react";
import { Empty, Head, PanelTitle } from "../../components/ui";
import { useChapters, useQuestions, rowsOf } from "../../hooks/data";
import { usingApi } from "../../services/api";
import { usePortal, useProfile } from "../../stores/portal";
import { subjects, type Subject } from "../../types";
import {
  defaultMarking,
  selectQuestions,
  summarize,
  wasAnswered,
} from "../assessment/engine";
import { canStudy } from "../subscriptions/access";
import { PracticeBank } from "./PracticeBank";
import "../../styles/study.css";
export const subjectIcons = [Atom, FlaskConical, FunctionSquare];
export default function Practice({ custom = false }: { custom?: boolean }) {
  const [params, setParams] = useSearchParams();
  if (custom) return <TestBuilder custom />;
  const test = params.get("mode") === "test";
  function setMode(testMode: boolean) {
    const next = new URLSearchParams(params);
    if (testMode) next.set("mode", "test");
    else next.delete("mode");
    setParams(next);
  }
  return <>
    <Head label="Study" title="Chapter-wise practice" />
    <div className="tabs study-mode" aria-label="Chapter-wise mode">
      <button aria-pressed={!test} onClick={() => setMode(false)}>Practice mode</button>
      <button aria-pressed={test} onClick={() => setMode(true)}>Test mode</button>
    </div>
    {test ? <TestBuilder /> : <PracticeBank />}
  </>;
}

function TestBuilder({ custom = false }: { custom?: boolean }) {
  const [params, setParams] = useSearchParams();
  const chapterParam = params.get("chapter") ?? "";
  const { data: chapters, isPending: loadingChapters } = useChapters();
  const { data: questions, isPending: loadingQuestions } = useQuestions();
  const profile = useProfile()!;
  const start = usePortal((s) => s.start);
  const navigate = useNavigate();
  const [selectedSubjects, setSubjects] = useState<Subject[]>([]);
  const [selectedChapters, setChapters] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [syllabus, setSyllabus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [count, setCount] = useState(5);
  const [minutes, setMinutes] = useState(30);
  const [timed, setTimed] = useState(profile.user.practiceTimer ?? false);
  const rows = rowsOf(profile.attempts);
  const attempted = new Set(rows.filter(wasAnswered).map((r) => r.id));
  const wrong = new Set(
    rows.filter((r) => r.outcome === "incorrect").map((r) => r.id),
  );
  if (loadingChapters || loadingQuestions)
    return <Empty>Loading practice…</Empty>;
  if (!chapters || !questions) return <Empty>Unable to load practice.</Empty>;
  const chapter = chapters.find((c) => c.id === chapterParam);
  const subject =
    chapter?.subject ??
    subjects.find((s) => s === params.get("subject")) ??
    "Physics";
  const available = chapters.filter((c) =>
    custom
      ? !selectedSubjects.length || selectedSubjects.includes(c.subject)
      : c.subject === subject,
  );
  const visible = available.filter((c) =>
    c.name.toLowerCase().includes(query.toLowerCase()),
  );
  const pool = questions.filter(
    (q) =>
      (custom
        ? !selectedSubjects.length || selectedSubjects.includes(q.subject)
        : q.subject === subject) &&
      (custom
        ? !selectedChapters.length || selectedChapters.includes(q.chapter ?? "")
        : !chapter || chapter.id === q.chapter) &&
      (!type ||
        (type === "multiple"
          ? q.multiple === true
          : q.kind === type && !q.multiple)) &&
      (!from || q.year >= Number(from)) &&
      (!to || q.year <= Number(to)) &&
      (status !== "attempted" || attempted.has(q.id)) &&
      (status !== "unattempted" || !attempted.has(q.id)) &&
      (status !== "incorrect" || wrong.has(q.id)) &&
      (status !== "bookmarked" || profile.bookmarks.includes(q.id)) &&
      (!syllabus ||
        (q.syllabus ??
          chapters.find((c) => c.id === q.chapter)?.syllabus ??
          "unverified") === syllabus),
  );
  const valid =
    Number.isInteger(count) &&
    count >= 1 &&
    count <= (usingApi ? Math.min(180,pool.length) : pool.length) &&
    (!timed || (Number.isInteger(minutes) && minutes >= 1 && minutes <= 240));
  const chapterQuestions = !custom && chapter
    ? new Set(questions.filter((q) => q.chapter === chapter.id).map((q) => q.id))
    : undefined;
  const chapterStats = chapterQuestions && summarize(rows.filter((r) => chapterQuestions.has(r.id)));
  const chapterAttempted = chapterQuestions ? [...chapterQuestions].filter((id) => attempted.has(id)).length : 0;
  const eligible = canStudy(profile);
  async function begin() {
    if (!valid || !canStudy(profile)) return;
    const id = await start({
      title: custom ? "Custom test" : (chapter?.name ?? subject + " practice"),
      source: custom ? "custom" : "chapter",
      sourceId: chapter?.id,
      mode: custom ? "exam" : "practice",
      ids: selectQuestions(
        pool.map((q) => q.id),
        count,
      ),
      minutes: timed ? minutes : undefined,
      marking: defaultMarking,
    });
    if(id)navigate("/assessment/" + id);
  }
  const toggleSubject = (s: Subject) => {
    const next = selectedSubjects.includes(s)
      ? selectedSubjects.filter((x) => x !== s)
      : [...selectedSubjects, s];
    setSubjects(next);
    setChapters((ids) =>
      ids.filter(
        (id) =>
          !next.length ||
          chapters.some((c) => c.id === id && next.includes(c.subject)),
      ),
    );
  };
  return (
    <>
      {custom && <Head
        label="STUDY"
        title={custom ? "Custom tests" : "Chapter-wise practice"}
        description={
          custom
            ? "Assemble an assessment from the questions you want to work on."
            : "Build confidence one chapter at a time."
        }
      />}
      {!custom && (
        <div className="tabs">
          {subjects.map((s, i) => {
            const Icon = subjectIcons[i];
            return (
              <button
                key={s}
                aria-pressed={s === subject}
                onClick={() => setParams({ subject: s, mode: "test" })}
              >
                <Icon size={17} />
                {s}
              </button>
            );
          })}
        </div>
      )}
      <div className={"split" + (custom ? " custom-builder-layout" : "")}>
        <section className="panel builder-chapters">
          <PanelTitle
            title={custom ? "Choose your subjects and chapters" : "Chapters"}
          />
          {custom && (
            <fieldset className="plain">
              <legend>Subjects (optional)</legend>
              <div className="row wrap">
                {subjects.map((s) => (
                  <label className="check" key={s}>
                    <input
                      type="checkbox"
                      checked={selectedSubjects.includes(s)}
                      onChange={() => toggleSubject(s)}
                    />
                    {s}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label>
            Find a chapter
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search chapters"
            />
          </label>
          {visible.length ? (
            <div className="chapter-pills" role="group" aria-label="Chapters">
              {visible.map((c) => {
                const selected = custom
                  ? selectedChapters.includes(c.id)
                  : chapter?.id === c.id;
                return (
                  <button
                    type="button"
                    className="chapter-pill"
                    key={c.id}
                    aria-pressed={selected}
                    onClick={() => {
                      if (custom) {
                        setChapters((ids) => selected ? ids.filter((id) => id !== c.id) : [...ids, c.id]);
                      } else {
                        setParams(selected ? { subject, mode: "test" } : { chapter: c.id, mode: "test" });
                      }
                    }}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          ) : <Empty>No chapters match your search.</Empty>}
        </section>
        <section className="panel builder">
          <PanelTitle
            title={custom ? "Test configuration" : "Practice configuration"}
          />
          <p>
            {custom
              ? (selectedSubjects.join(", ") || "All subjects") +
                " · " +
                (selectedChapters.length || "All") +
                " chapters"
              : (chapter?.name ?? "All " + subject + " questions")}
          </p>
          {chapterQuestions && chapterStats && (
            <div className="chapter-progress">
              <p>
                {chapterQuestions.size} available · {chapterAttempted} attempted ·{" "}
                {chapterStats.graded ? chapterStats.accuracy + "% accuracy" : "No accuracy yet"}
              </p>
              <progress
                max={chapterQuestions.size || 1}
                value={chapterAttempted}
                aria-label={chapter?.name + " practice progress"}
              />
            </div>
          )}
          <div className="filters">
            <label>
              Question type
              <select value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">All types</option>
                <option value="mcq">Single-answer MCQ</option>
                <option value="multiple">Multiple-answer MCQ</option>
                <option value="numerical">Numerical</option>
              </select>
            </label>
            <label>
              Question history
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">All questions</option>
                <option value="unattempted">Unattempted only</option>
                <option value="incorrect">Previously incorrect</option>
                {!custom && (
                  <>
                    <option value="attempted">Previously attempted</option>
                    <option value="bookmarked">Bookmarked</option>
                  </>
                )}
              </select>
            </label>
            <label>
              From year
              <select value={from} onChange={(e) => setFrom(e.target.value)}>
                <option value="">Any year</option>
                {[2022, 2023, 2024, 2025, 2026].map((y) => (
                  <option key={y}>{y}</option>
                ))}
              </select>
            </label>
            <label>
              To year
              <select value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="">Any year</option>
                {[2022, 2023, 2024, 2025, 2026].map((y) => (
                  <option key={y}>{y}</option>
                ))}
              </select>
            </label>
            {!custom && (
              <label>
                Syllabus status
                <select
                  value={syllabus}
                  onChange={(e) => setSyllabus(e.target.value)}
                >
                  <option value="">All statuses</option>
                  <option value="source-removed">
                    Flagged out of syllabus by source
                  </option>
                  <option value="unverified">Unverified</option>
                </select>
              </label>
            )}
            <label>
              Question count
              <input
                type="number"
                min="1"
                max={pool.length || 1}
                value={count || ""}
                onChange={(e) => setCount(Number(e.target.value))}
              />
            </label>
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={timed}
              onChange={(e) => setTimed(e.target.checked)}
            />
            Timed session
          </label>
          {timed && (
            <label>
              Minutes
              <input
                type="number"
                min="1"
                max="240"
                value={minutes || ""}
                onChange={(e) => setMinutes(Number(e.target.value))}
              />
            </label>
          )}
          <div className="builder-actions">
          <div className="notice" aria-live="polite">
            {pool.length} eligible · {count} selected ·{" "}
            {timed ? minutes + " min" : "Untimed"}
            {!valid && <p>Choose a valid question count and duration.</p>}
          </div>
          {!eligible && (
            <p>
              <Link to="/subscription">Activate trial or manage access</Link> to
              start.
            </p>
          )}
          <button
            className="button primary wide"
            disabled={!valid || !eligible}
            onClick={begin}
          >
            {custom ? "Start custom test" : "Start practice"}
          </button>
          </div>
        </section>
      </div>
    </>
  );
}
