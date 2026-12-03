import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Empty, Head, dateLabel } from "../../components/ui";
import {
  QuestionContent,
  answerLabel,
  AnswerKey,
  Explanation,
  RichContent,
} from "../../components/assessment/QuestionContent";
import { chapterOf, rowsOf, useChapters } from "../../hooks/data";
import { questionById } from "../../services/catalogue";
import { ReviewContent } from "../../components/assessment/ReviewContent";
import { usePortal, useProfile } from "../../stores/portal";
import { subjects } from "../../types";
import { defaultMarking, groupPerformance } from "../assessment/engine";
import { canStudy } from "../subscriptions/access";
export const weakConfig = { minimumUniqueQuestions: 5, accuracyBelow: 60 };
export default function Revision({
  kind,
}: {
  kind: "bookmarks" | "mistakes" | "weak";
}) {
  const [subject, setSubject] = useState("");
  const [chapter, setChapter] = useState("");
  const [limit, setLimit] = useState(8);
  const profile = useProfile()!;
  const { data: chapters = [] } = useChapters();
  const start = usePortal((s) => s.start);
  const bookmark = usePortal((s) => s.bookmark);
  const navigate = useNavigate();
  const rows = rowsOf(profile.attempts);
  const chapterList = chapters.filter((c) => !subject || c.subject === subject);
  const incorrectIds = [
    ...new Set(rows.filter((r) => r.outcome === "incorrect").map((r) => r.id)),
  ];
  const questions = (
    kind === "bookmarks" ? profile.bookmarks : incorrectIds
  ).filter((id) => {
    const q = questionById.get(id);
    return (
      q &&
      (!subject || subject === q.subject) &&
      (!chapter || chapter === q.chapter)
    );
  });
  const weak = groupPerformance(rows, chapterOf)
    .filter(
      (g) =>
        g.accuracy < weakConfig.accuracyBelow &&
        new Set(
          rows
            .filter(
              (r) =>
                chapterOf(r.id) === g.name &&
                (r.outcome === "correct" || r.outcome === "incorrect"),
            )
            .map((r) => r.id),
        ).size >= weakConfig.minimumUniqueQuestions &&
        chapterList.some((c) => c.id === g.name) &&
        (!chapter || g.name === chapter),
    )
    .sort((a, b) => a.accuracy - b.accuracy);
  const title =
    kind === "bookmarks"
      ? "Bookmarked questions"
      : kind === "mistakes"
        ? "Mistake notebook"
        : "Weak chapters";
  return (
    <>
      <Head
        label="REVISION"
        title={title}
        description={
          kind === "weak"
            ? "Revisit chapters below " +
              weakConfig.accuracyBelow +
              "% accuracy after attempting at least " +
              weakConfig.minimumUniqueQuestions +
              " different questions."
            : kind === "mistakes"
              ? "Review previous errors and practise them again."
              : "Return to the questions you saved while studying."
        }
      />
      <div className="filters">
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
          <select value={chapter} onChange={(e) => setChapter(e.target.value)}>
            <option value="">All chapters</option>
            {chapterList.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {kind === "weak" ? (
        weak.length ? (
          <div className="grid two">
            {weak.map((g) => (
              <article className="panel" key={g.name}>
                <h2>{chapters.find((c) => c.id === g.name)?.name}</h2>
                <p>
                  {g.attempted} responses · {g.accuracy}% accuracy
                </p>
                <Link
                  className="button secondary"
                  to={"/practice?chapter=" + g.name}
                >
                  Practise chapter
                </Link>
              </article>
            ))}
          </div>
        ) : (
          <Empty>
            No chapters meet the revision threshold for these filters.
          </Empty>
        )
      ) : questions.length ? (
        <div className="stack">
          {questions.slice(0, limit).map((id) => (
            <ReviewContent key={id} id={id}>
              {(q) => {
                const related = profile.attempts
                  .filter((a) =>
                    a.result?.rows.some(
                      (r) =>
                        r.id === q.id &&
                        (r.outcome === "correct" || r.outcome === "incorrect"),
                    ),
                  )
                  .sort((a, b) => (b.finished ?? 0) - (a.finished ?? 0));
                const errors = related.filter((a) =>
                  a.result?.rows.some(
                    (r) => r.id === q.id && r.outcome === "incorrect",
                  ),
                );
                const first = errors.at(-1);
                return (
                  <article className="panel" key={q.id}>
                    <div className="eyebrow">
                      {q.subject} ·{" "}
                      {chapters.find((c) => c.id === q.chapter)?.name ??
                        "Unmapped"}{" "}
                      · {q.year}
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
                    {kind === "mistakes" && first && (
                      <details>
                        <summary>Review previous answer</summary>
                        <p>
                          <Link to={"/reports/" + first.id}>
                            {first.config.title}
                          </Link>{" "}
                          · {dateLabel(first.finished!)}
                        </p>
                        <p>
                          Previous answer:{" "}
                          {answerLabel(q, errors[0].responses[q.id]?.value)} ·
                          Correct answer: <AnswerKey question={q} />
                        </p>
                        <p>
                          {errors.length} incorrect{" "}
                          {errors.length === 1 ? "attempt" : "attempts"} · Last
                          practised {dateLabel(related[0].finished!)}
                        </p>
                        <Explanation question={q} />
                      </details>
                    )}
                    <div className="row wrap">
                      <button
                        className="button primary"
                        disabled={!canStudy(profile)}
                        onClick={() =>
                          navigate(
                            "/assessment/" +
                              start({
                                title: title + " practice",
                                source: "chapter",
                                sourceId: q.chapter,
                                mode: "practice",
                                ids: [q.id],
                                marking: defaultMarking,
                              }),
                          )
                        }
                      >
                        Practise question
                      </button>
                      {kind === "bookmarks" && (
                        <button
                          className="button secondary"
                          onClick={() => bookmark(q.id)}
                        >
                          Remove bookmark
                        </button>
                      )}
                    </div>
                  </article>
                );
              }}
            </ReviewContent>
          ))}
          {questions.length > limit && (
            <button
              className="button secondary"
              onClick={() => setLimit((n) => n + 8)}
            >
              Show more questions
            </button>
          )}
        </div>
      ) : (
        <Empty>
          {kind === "bookmarks"
            ? "No bookmarks match these filters. Save questions during an assessment or in a report."
            : "No missed questions match these filters."}
        </Empty>
      )}
    </>
  );
}
