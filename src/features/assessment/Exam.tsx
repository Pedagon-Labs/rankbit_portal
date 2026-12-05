import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useBlocker, useNavigate, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Bookmark, Check, Clock3, Flag, Grid3X3, Moon, X } from "lucide-react";
import { Brand, Empty } from "../../components/ui";
import { Modal } from "../../components/ui/Modal";
import {
  QuestionContent,
  RichContent,
  AnswerKey,
  Explanation,
} from "../../components/assessment/QuestionContent";
import { apiNow, usingApi } from "../../services/api";
import { questionById } from "../../services/catalogue";
import { useReviewedQuestion } from "../../hooks/data";
import { useAttemptQuestion } from "./useAttemptQuestion";
import {
  usePortal,
  useProfile,
  move,
  openTimedAttempt,
  retryAttemptSave,
  saveResponse,
  submit,
  submitOnPageExit,
} from "../../stores/portal";
import { subjects, type Attempt, type Response } from "../../types";
import {
  expired,
  outcome,
  validNumber,
  pause,
  resume,
  questionRule,
} from "./engine";
import { useNow } from "../subscriptions/access";
const legends = [
  "Not visited",
  "Visited, unanswered",
  "Answered",
  "Marked for review",
  "Answered and marked",
];
function paletteState(r?: Response) {
  return !r?.visited ? 0 : r.review ? (r.value ? 4 : 3) : r.value ? 2 : 1;
}
function clock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
export default function Exam() {
  const { id } = useParams();
  const profile = useProfile();
  const attempt = profile?.attempts.find((a) => a.id === id);
  return profile && attempt ? (
    <AttemptEntry key={profile.user.id + ":" + attempt.id} attempt={attempt} />
  ) : (
    <main className="loading">
      <Empty>
        Assessment unavailable. <Link to="/history">See test history</Link>
      </Empty>
    </main>
  );
}
function AttemptEntry({ attempt }: { attempt: Attempt }) {
  const [visit] = useState(() => crypto.randomUUID());
  const [ready, setReady] = useState(typeof attempt.deadline !== "number");
  const [failed, setFailed] = useState(false);
  const navigate = useNavigate();
  const client = useQueryClient();
  const owner = useProfile()!.user.id;
  const previous = useRef<Promise<void> | undefined>(undefined);
  const id = attempt.id;
  function open() {
    setFailed(false);
    previous.current ??= openTimedAttempt(id, visit);
    void previous.current.then(() => setReady(true), () => {
      previous.current = undefined;
      setFailed(true);
    });
  }
  useEffect(() => {
    if (attempt.finished !== undefined) {
      client.removeQueries({ queryKey: ["assessment-question", owner, id] });
      navigate("/reports/" + id, { replace: true });
    } else if (!ready && !failed) open();
  }, [attempt.finished, client, id, navigate, owner, ready, failed]);
  if (attempt.finished !== undefined || !ready)
    return <main className="loading">
      {failed ? <p role="alert">Could not open this assessment. <button className="text-button" onClick={open}>Retry</button></p>
        : <p role="status">Opening assessment…</p>}
    </main>;
  return <Workspace attempt={attempt} />;
}

function Workspace({ attempt: a }: { attempt: Attempt }) {
  const navigate = useNavigate();
  const profile = useProfile()!;
  const bookmark = usePortal((s) => s.bookmark);
  const setTheme = usePortal((s) => s.setTheme);
  const saveStatus = usePortal((s) => s.saveStatus[a.id]);
  const [dialog, setDialog] = useState<"submit" | "leave">();
  const [palette, setPalette] = useState(false);
  const [error, setError] = useState("");
  const [submissionError, setSubmissionError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [draft, setDraft] = useState<{ id: string; value: string }>();
  const localNow = useNow(500);
  const now = usingApi ? apiNow() : localNow;
  const timed = typeof a.deadline === "number";
  const allowExit = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      a.finished === undefined &&
      !allowExit.current &&
      currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (blocker.state === "blocked") setDialog("leave");
  }, [blocker.state]);
  useEffect(() => {
    const update = (visible: boolean) =>
      usePortal
        .getState()
        .updateAttempt(a.id, (attempt) =>
          (visible ? resume : pause)(attempt, Date.now()),
        );
    const onVisibility = () => update(!document.hidden);
    const onHide = () => update(false);
    const onPageExit = () => {
      onHide();
      if (timed && !allowExit.current) submitOnPageExit(a.id);
    };
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageExit);
    function onPageShow(event: PageTransitionEvent) {
      if (timed && event.persisted) void complete();
      else onVisibility();
    }
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageExit);
      window.removeEventListener("pageshow", onPageShow);
      onHide();
    };
  }, [a.id, timed]);
  function closeDialog() {
    if (blocker.state === "blocked") blocker.reset();
    setDialog(undefined);
  }
  function exit() {
    allowExit.current = true;
    if (blocker.state === "blocked") blocker.proceed();
    else navigate("/history");
  }
  const id = a.config.ids[a.index];
  const content = useAttemptQuestion(profile.user.id, a);
  const q = content.data ?? questionById.get(id);
  const r = a.responses[id];
  const answered = (ids: string[]) =>
    ids.filter((id) => Boolean(a.responses[id]?.value)).length;
  const { groups, indices } = useMemo(() => {
    const groups = new Map<string, string[]>();
    const indices = new Map<string, number>();
    a.config.ids.forEach((id, index) => {
      const subject = questionById.get(id)?.subject ?? "Unavailable";
      if (!groups.has(subject)) groups.set(subject, []);
      groups.get(subject)!.push(id);
      indices.set(id,index);
    });
    return {groups,indices};
  }, [a.config.ids]);
  const present = [...subjects, "Unavailable"].filter(subject => groups.has(subject));
  const ofSubject = (s: string) => groups.get(s) ?? [];
  const showingCheck =
    a.config.mode === "practice" &&
    r.checked !== undefined &&
    r.checked === r.value;
  const review = useReviewedQuestion(id, showingCheck, a.id);
  const checked = showingCheck ? review.data : undefined;
  const grade = checked
    ? outcome(checked, r.value, a.config.marking)
    : undefined;
  const rule = q ? questionRule(q, a.config.marking) : a.config.marking.numerical;
  async function complete(automatic=false) {
    setSubmitting(true);
    setSubmissionError("");
    try {
      await submit(a.id,automatic);
    } catch {
      setSubmissionError("Submission could not be saved. Try again.");
    } finally {
      setSubmitting(false);
    }
  }
  useEffect(() => {
    if (expired(a, now) && !submitting && !submissionError) void complete(true);
  }, [a, now, submitting, submissionError]);
  useEffect(() => {
    if (a.finished !== undefined) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [a.finished]);
  function go(index: number) {
    if (!validate()) return;
    setDraft(undefined);
    setError("");
    move(a.id, index);
  }
  function update(value?: string) {
    setDraft(undefined);
    setError("");
    saveResponse(a.id, id, { value, checked: undefined });
  }
  function validate() {
    if (
      q?.kind === "numerical" &&
      draft?.id === id &&
      draft.value &&
      !validNumber(draft.value, rule.integer)
    ) {
      setError(
        rule.integer
          ? "Enter a valid integer."
          : "Enter a valid decimal number.",
      );
      return false;
    }
    return true;
  }
  function changeNumber(value: string) {
    setDraft({ id, value });
    setError("");
    saveResponse(a.id, id, {
      value: validNumber(value, rule.integer) ? value : undefined,
      checked: undefined,
    });
  }

  return (
    <main className="exam">
      <header className="exam-header">
        <Brand />
        <div className="exam-name">
          <strong>{a.config.title}</strong>
          <small aria-live="polite">
            {saveStatus === "failed" ? (
              <button className="text-button" onClick={() => retryAttemptSave(a.id)}>
                Save failed. Retry
              </button>
            ) : saveStatus === "pending" ? "Saving…" : (
              <><Check size={13} /> {usingApi ? "Saved" : "Saved on this device"}</>
            )}
          </small>
        </div>
        <div className="exam-tools">
          <span className="clock">
            <Clock3 size={17} />
            {a.deadline ? clock(a.deadline - now) : "Untimed"}
          </span>
          <button
            className="icon-button"
            aria-label="Toggle theme"
            onClick={() =>
              setTheme(
                document.documentElement.dataset.theme === "dark"
                  ? "light"
                  : "dark",
              )
            }
          >
            <Moon size={17} />
          </button>
          <button
            className="button secondary"
            onClick={() => setDialog("leave")}
          >
            Exit
          </button>
          <button
            className="button primary"
            onClick={() => {
              if (validate()) setDialog("submit");
            }}
          >
            Submit test
          </button>
        </div>
      </header>
      <div className="exam-body">
        <section className="exam-work">
          <nav className="tabs" aria-label="Exam subjects">
            {present.map((s) => (
              <button
                key={s}
                aria-pressed={s === (q?.subject ?? "Unavailable")}
                onClick={() => go(indices.get(ofSubject(s)[0])!)}
              >
                {s}
              </button>
            ))}
          </nav>
          <article className="panel question-panel" key={id}>
            <div className="row between">
              <div>
                <div className="eyebrow">
                  {!q ? "QUESTION UNAVAILABLE" : q.multiple
                    ? "MULTIPLE-ANSWER MCQ"
                    : q.kind === "mcq"
                      ? "SINGLE CORRECT MCQ"
                      : "NUMERICAL ANSWER"}
                </div>
                <h1>Question {a.index + 1}</h1>
              </div>
              <div className="row">
                {!q || q.gradingPending ? (
                  <span className="tag">Answer key pending</span>
                ) : (
                  <>
                    <span className="tag correct">+{rule.correct}</span>
                    <span className="tag incorrect">{rule.incorrect}</span>
                  </>
                )}
                <button
                  className={
                    "icon-button " +
                    (profile.bookmarks.includes(id) ? "selected" : "")
                  }
                  aria-label="Bookmark question"
                  aria-pressed={profile.bookmarks.includes(id)}
                  onClick={() => bookmark(id)}
                >
                  <Bookmark size={19} />
                </button>
              </div>
            </div>
            {content.isError ? (
              <Empty>
                Question content could not be loaded.{" "}
                <button
                  className="text-button"
                  onClick={() => void content.refetch()}
                >
                  Retry
                </button>
              </Empty>
            ) : !content.data || !q ? (
              <Empty>
                <span role="status">Loading question…</span>
              </Empty>
            ) : (
              <>
                <QuestionContent question={q} />
                {q.kind === "mcq" ? (
                  <fieldset className="options">
                    <legend className={q.multiple ? undefined : "sr-only"}>
                      {q.multiple
                        ? "Select all applicable answers"
                        : "Select one answer"}
                    </legend>
                    {q.options?.map((option, i) => {
                      const selected = (r.value ?? "")
                        .split(",")
                        .includes(String(i));
                      return (
                        <label className={selected ? "chosen" : ""} key={i}>
                          <input
                            type={q.multiple ? "checkbox" : "radio"}
                            name={q.id}
                            checked={selected}
                            onChange={() => {
                              if (!q.multiple) return update(String(i));
                              const values = (r.value ?? "")
                                .split(",")
                                .filter(Boolean);
                              const next = selected
                                ? values.filter((value) => value !== String(i))
                                : [...values, String(i)];
                              update(next.sort().join(",") || undefined);
                            }}
                          />
                          <span className="option-letter">
                            {q.optionLabels?.[i] ?? "ABCD"[i]}
                          </span>
                          <RichContent html={option} />
                        </label>
                      );
                    })}
                  </fieldset>
                ) : (
                  <NumberInput
                    key={id}
                    value={(draft?.id === id ? draft.value : r.value) ?? ""}
                    isInteger={rule.integer}
                    change={changeNumber}
                  />
                )}
                {error && (
                  <p className="incorrect" role="alert">
                    {error}
                  </p>
                )}
                {a.config.mode === "practice" && (
                  <button
                    className="button secondary"
                    disabled={!r.value}
                    onClick={() => {
                      if (validate()) saveResponse(a.id, id, { checked: r.value });
                    }}
                  >
                    Check answer
                  </button>
                )}
                {showingCheck && review.isPending && (
                  <p role="status">Checking answer…</p>
                )}
                {showingCheck && review.isError && (
                  <p role="alert">
                    Answer review is unavailable.{" "}
                    <button
                      className="text-button"
                      onClick={() => void review.refetch()}
                    >
                      Retry
                    </button>
                  </p>
                )}
                {checked && (
                  <div className="notice">
                    <strong className={grade}>
                      {grade === "pending"
                        ? "Ungraded"
                        : grade === "dropped"
                          ? "Dropped · +" + checked.bonusMarks
                          : grade === "correct"
                            ? "Correct"
                            : "Incorrect"}
                    </strong>
                    <p>
                      Correct answer: <AnswerKey question={checked} />
                    </p>
                    <Explanation question={checked} />
                  </div>
                )}
              </>
            )}
            {submissionError && (
              <p role="alert">
                {submissionError}{" "}
                <button className="text-button" onClick={() => void complete()}>
                  Retry submission
                </button>
              </p>
            )}
          </article>
          <div className="exam-actions">
            <button
              className="button secondary"
              disabled={!a.index}
              onClick={() => go(a.index - 1)}
            >
              Previous
            </button>
            <button className="button secondary" onClick={() => update()}>
              Clear response
            </button>
            <button
              className="button secondary"
              aria-pressed={Boolean(r.review)}
              onClick={() => saveResponse(a.id, id, { review: !r.review })}
            >
              <Flag size={15} />{" "}
              {r.review ? "Remove review flag" : "Mark for review"}
            </button>
            <button
              className="button secondary"
              disabled={a.index === a.config.ids.length - 1}
              onClick={() => {
                if (validate()) {
                  saveResponse(a.id, id, { review: true });
                  go(a.index + 1);
                }
              }}
            >
              Review and next
            </button>
            <button
              className="button primary"
              onClick={() => {
                if (validate())
                  a.index === a.config.ids.length - 1
                    ? setDialog("submit")
                    : go(a.index + 1);
              }}
            >
              {a.index === a.config.ids.length - 1
                ? "Review submission"
                : "Save and next"}
            </button>
          </div>
        </section>
        <aside className={"exam-palette " + (palette ? "open" : "")}>
          <button
            className="button secondary palette-toggle"
            onClick={() => setPalette((v) => !v)}
            aria-expanded={palette}
          >
            <Grid3X3 size={17} /> Question palette
          </button>
          <div className="palette-content">
            <h2>Question palette</h2>
            <p>
              {answered(a.config.ids)} of {a.config.ids.length} answered
            </p>
            {present.map((s) => (
              <section key={s}>
                <div className="row between">
                  <h3>{s}</h3>
                  <small>
                    {answered(ofSubject(s))}/{ofSubject(s).length}
                  </small>
                </div>
                <div className="palette-grid">
                  {ofSubject(s).map((id) => {
                    const n = indices.get(id)!;
                    const status = paletteState(a.responses[id]);
                    return (
                      <button
                        aria-current={n === a.index ? "step" : undefined}
                        key={id}
                        className={"palette-cell state-" + status}
                        aria-label={
                          "Question " + (n + 1) + ", " + legends[status]
                        }
                        onClick={() => {
                          go(n);
                          setPalette(false);
                        }}
                      >
                        {n + 1}
                        {status === 2 ? (
                          <Check size={9} />
                        ) : status >= 3 ? (
                          <Flag size={9} />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
            <div className="legend">
              {legends.map((l, i) => (
                <span key={l}>
                  <i className={"state-" + i} />
                  {l}
                </span>
              ))}
            </div>
          </div>
        </aside>
      </div>
      <Modal
        open={Boolean(dialog)}
        setOpen={(v) => {
          if (!v) closeDialog();
        }}
        title={dialog === "leave" ? "Exit assessment?" : "Submit assessment?"}
        description={
          dialog === "leave"
            ? timed ? "Leaving submits your answers and ends this timed assessment." : "Your saved responses will be available in Test history."
            : "Confirm when you’re ready to see your result."
        }
      >
        {dialog === "submit" && (
          <>
            <dl className="summary-list">
              {[
                ["Total", a.config.ids.length],
                ["Answered", answered(a.config.ids)],
                ["Unanswered", a.config.ids.length - answered(a.config.ids)],
                [
                  "Marked for review",
                  Object.values(a.responses).filter((r) => r.review).length,
                ],
                [
                  "Answered and marked",
                  Object.values(a.responses).filter((r) => r.review && r.value)
                    .length,
                ],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {present.map((s) => (
              <div key={s} className="row between">
                <span>{s}</span>
                <span>
                  {answered(ofSubject(s))}/{ofSubject(s).length} answered
                </span>
              </div>
            ))}
          </>
        )}
        {submissionError && <p role="alert">{submissionError}</p>}
        <div className="modal-actions">
          <button className="button secondary" onClick={closeDialog}>
            <X size={15} /> Continue assessment
          </button>
          <button
            className="button primary"
            disabled={submitting}
            onClick={() => (dialog === "leave" && !timed ? exit() : void complete())}
          >
            {submitting
                ? "Submitting…"
                : dialog === "leave"
                  ? timed ? "Submit and exit" : "Exit to history"
                  : "Confirm submission"}
          </button>
        </div>
      </Modal>
    </main>
  );
}
function NumberInput({
  value,
  change,
  isInteger,
}: {
  value: string;
  change: (s: string) => void;
  isInteger?: boolean;
}) {
  return (
    <label className="number-answer">
      {isInteger ? "Integer answer" : "Numerical answer"}
      <input
        aria-label="Numerical answer"
        type="text"
        value={value}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
      />
    </label>
  );
}
