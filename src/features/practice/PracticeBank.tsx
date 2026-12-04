import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { Bookmark } from "lucide-react";
import { AnswerKey, Explanation, QuestionContent } from "../../components/assessment/QuestionContent";
import { QuestionOptions } from "../../components/assessment/QuestionOptions";
import { QuestionSkeleton } from "../../components/assessment/QuestionSkeleton";
import { dateLabel, Empty } from "../../components/ui";
import { rowsOf, useCatalogue } from "../../hooks/data";
import { api, usingApi } from "../../services/api";
import { loadQuestion, loadReview } from "../../services/catalogue";
import { usePortal, useProfile } from "../../stores/portal";
import { subjects, type Question, type ReviewedQuestion } from "../../types";
import { wasAnswered } from "../assessment/engine";
import { canStudy } from "../subscriptions/access";

const pageSize = 15;
const questionType = (q: Question) => q.kind === "numerical" ? "Numerical" : q.multiple ? "Multiple-answer MCQ" : "Single-answer MCQ";
const path = (id: string) => "/api/practice/questions/" + encodeURIComponent(id);
const practicePrompt = (owner: string, id: string) => ({
  queryKey: ["practice-question", owner, id],
  queryFn: () => usingApi ? api<Question>(path(id)) : loadQuestion(id),
  staleTime: 60_000,
  gcTime: 120_000,
});

export function PracticeBank() {
  const [params, setParams] = useSearchParams();
  const { data, isError, refetch } = useCatalogue();
  const profile = useProfile()!;
  const bookmark = usePortal(s => s.bookmark);
  const [search, setSearch] = useState("");
  const chapter = data?.chapters.find(c => c.id === params.get("chapter"));
  const subject = chapter?.subject ?? subjects.find(s => s === params.get("subject")) ?? "Physics";
  if (!data) return isError ? <p role="alert">Could not load chapters. <button className="text-button" onClick={() => void refetch()}>Retry</button></p> : <QuestionSkeleton />;

  const progress = new Set(rowsOf(profile.attempts).filter(wasAnswered).map(row => row.id));
  const byChapter = new Map<string, Question[]>();
  for (const q of data.questions) {
    if (q.chapter && q.subject === subject) {
      const list = byChapter.get(q.chapter) ?? [];
      list.push(q);
      byChapter.set(q.chapter, list);
    }
  }
  const chapters = data.chapters.filter(c => c.subject === subject && c.name.toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="study-layout">
    <div className="tabs" aria-label="Subjects">
      {subjects.map(s => <button key={s} aria-pressed={s === subject} onClick={() => {
        setSearch("");
        setParams({ subject: s });
      }}>{s}</button>)}
    </div>
    {chapter ? <ChapterBank key={chapter.id} name={chapter.name} questions={byChapter.get(chapter.id) ?? []}
      papers={data.papers} eligible={canStudy(profile)} bookmarks={profile.bookmarks} bookmark={bookmark}
      owner={profile.user.id} goBack={() => setParams({ subject })} />
      : <section className="panel">
        <h2>{subject} chapters</h2>
        <label>Find a chapter<input type="search" placeholder="Search chapters" value={search} onChange={e => setSearch(e.target.value)} /></label>
        <ul className="practice-chapters study-list">{chapters.map(c => {
          const questions = byChapter.get(c.id) ?? [];
          const attempted = questions.filter(q => progress.has(q.id)).length;
          return <li key={c.id}><Link className="panel practice-chapter" to={"?chapter=" + encodeURIComponent(c.id)}>
            <strong>{c.name}</strong><small>{questions.length} available · {attempted} attempted</small>
          </Link></li>;
        })}</ul>
        {!chapters.length && <Empty>No chapters match your search.</Empty>}
      </section>}
  </div>;
}

function ChapterBank({ name, questions, papers, eligible, bookmarks, bookmark, owner, goBack }: {
  name: string; questions: Question[]; papers: NonNullable<ReturnType<typeof useCatalogue>["data"]>["papers"];
  eligible: boolean; bookmarks: string[]; bookmark: (id: string) => void; owner: string; goBack: () => void;
}) {
  const [year, setYear] = useState("");
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string>();
  const detail = useRef<HTMLElement>(null);
  const client = useQueryClient();
  const years = [...new Set(questions.map(q => q.year))].sort((a, b) => b - a);
  const filtered = questions.filter(q => (!year || String(q.year) === year) && (!kind || questionType(q) === kind));
  const index = filtered.findIndex(q => q.id === selected);
  const current = index < 0 ? undefined : filtered[index];
  const previous = index > 0 ? filtered[index - 1] : undefined;
  const next = index < 0 ? undefined : filtered[index + 1];
  const pages = Math.ceil(filtered.length / pageSize);
  const paperByQuestion = new Map(papers.flatMap(paper => paper.questionIds.map(id => [id, paper] as const)));
  useEffect(() => {
    if (!eligible) return;
    for (const adjacent of [previous?.id, next?.id]) {
      if (adjacent) void client.prefetchQuery(practicePrompt(owner, adjacent));
    }
  }, [eligible, client, owner, previous?.id, next?.id]);
  function select(id: string) {
    setPage(Math.floor(filtered.findIndex(q => q.id === id) / pageSize));
    setSelected(id);
    requestAnimationFrame(() => detail.current?.focus());
  }

  return <section className="panel practice-bank">
    <div className="row between wrap"><h2>{name}</h2><button className="text-button" onClick={goBack}>Back to chapters</button></div>
    {!eligible && <p className="notice">An active trial or pass is required to solve questions. <Link to="/subscription">View passes</Link></p>}
    <div className="filters">
      <label>Examination year<select value={year} onChange={e => { setYear(e.target.value); setPage(0); setSelected(undefined); }}>
        <option value="">All years</option>{years.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>Question type<select value={kind} onChange={e => { setKind(e.target.value); setPage(0); setSelected(undefined); }}>
        <option value="">All types</option>{[...new Set(questions.map(questionType))].map(type => <option key={type}>{type}</option>)}
      </select></label>
    </div>
    <div className={"practice-bank-grid" + (current ? " has-question" : "")}>
      <div>
        {filtered.length ? <ul className="study-list practice-question-list">
          {filtered.slice(page * pageSize, (page + 1) * pageSize).map((q, i) => {
            const paper = paperByQuestion.get(q.id);
            const active = selected === q.id;
            return <li key={q.id}>
              <button className="practice-question-link" disabled={!eligible} aria-current={active ? "true" : undefined}
                onClick={() => select(q.id)}>
                <strong>Question {page * pageSize + i + 1}</strong>
                <small>{paper ? <>{dateLabel(paper.date)} · Session {paper.session} · Shift {paper.shift}</> : q.year} · {questionType(q)}</small>
              </button>
              <button className="icon-button" aria-label={"Bookmark question " + (page * pageSize + i + 1)} disabled={!eligible}
                aria-pressed={bookmarks.includes(q.id)} onClick={() => bookmark(q.id)}><Bookmark size={17} /></button>
            </li>;
          })}
        </ul> : <Empty>No questions match these filters.</Empty>}
        {pages > 1 && <div className="row between">
          <button className="button secondary" disabled={!page} onClick={() => setPage(page - 1)}>Previous page</button>
          <small>{page + 1} / {pages}</small>
          <button className="button secondary" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next page</button>
        </div>}
      </div>
      {current && eligible && <article className="study-question" aria-label="Practice question" tabIndex={-1} ref={detail}>
        <div className="row between wrap">
          <h3>Question {index + 1}</h3>
          <div className="row">
            <button className="text-button" onClick={() => setSelected(undefined)}>Back to question list</button>
            <button className="icon-button" aria-label="Bookmark open question" aria-pressed={bookmarks.includes(current.id)}
              onClick={() => bookmark(current.id)}><Bookmark size={18} /></button>
          </div>
        </div>
        <PracticeQuestion key={current.id} id={current.id} owner={owner} />
        <div className="row between">
          <button className="button secondary" disabled={!previous} onClick={() => previous && select(previous.id)}>Previous question</button>
          <button className="button secondary" disabled={!next} onClick={() => next && select(next.id)}>Next question</button>
        </div>
      </article>}
    </div>
  </section>;
}

function PracticeQuestion({ id, owner }: { id: string; owner: string }) {
  const prompt = useQuery(practicePrompt(owner, id));
  const [answer, setAnswer] = useState("");
  const [solution, setSolution] = useState<ReviewedQuestion>();
  const [reveal, setReveal] = useState<"idle" | "loading" | "error">("idle");
  const [revealError, setRevealError] = useState("");
  const q = prompt.data;
  async function showSolution() {
    setReveal("loading");
    try {
      setSolution(await (usingApi ? api<ReviewedQuestion>(path(id) + "?solution=true") : loadReview(id)));
      setReveal("idle");
    } catch (error) {
      setRevealError(error instanceof Error ? error.message : "Could not load the solution.");
      setReveal("error");
    }
  }
  if (!q) return prompt.isError
    ? <p role="alert">Could not load the question. <button className="text-button" onClick={() => void prompt.refetch()}>Retry</button></p>
    : <QuestionSkeleton />;
  const accepted = solution && !solution.gradingPending && typeof solution.bonusMarks !== "number"
    ? solution.acceptedAnswers ?? (solution.answer ? [solution.answer] : []) : undefined;
  return <>
    <QuestionContent question={q} />
    {q.kind === "numerical" ? <label>Your numerical answer<input value={answer} onChange={e => setAnswer(e.target.value)} readOnly={!!solution} /></label>
      : <QuestionOptions question={q} value={answer} onChange={solution ? undefined : setAnswer}
        accepted={accepted} incorrect={!!answer && !!accepted?.length && !accepted.includes(answer)} />}
    {solution
      ? <section className="study-explanation"><h4>Answer and explanation</h4>
          <p><strong>Accepted answer</strong> · <AnswerKey question={solution} /></p>
          <Explanation question={solution} />
        </section>
      : <p><button className="button primary" disabled={reveal === "loading"} onClick={() => void showSolution()}>
        {reveal === "loading" ? "Loading solution…" : "Show answer & explanation"}
      </button></p>}
    {reveal === "error" && <p role="alert">{revealError}</p>}
  </>;
}
