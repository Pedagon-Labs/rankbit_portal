import type {
  Attempt,
  Configuration,
  Outcome,
  ReviewedQuestion,
  Question,
} from "../../types/index.ts";
export const defaultMarking = {
  mcq: { correct: 4, incorrect: -1 },
  numerical: { correct: 4, incorrect: -1, tolerance: 0.001 },
};
export function validNumber(value: string, integer = false) {
  return (
    /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim()) &&
    Number.isFinite(Number(value)) &&
    (!integer || Number.isInteger(Number(value)))
  );
}
export function transition(a: Attempt, index: number, now: number) {
  const next = Math.min(a.config.ids.length - 1, Math.max(0, index));
  if (a.finished !== undefined || next === a.index || expired(a, now)) return a;
  const previous = accountTime(a, now);
  const id = a.config.ids[next];
  return {
    ...previous,
    index: next,
    entered: now,
    responses: {
      ...previous.responses,
      [id]: {
        ...previous.responses[id],
        ms: previous.responses[id]?.ms ?? 0,
        visited: true,
      },
    },
  };
}
function accountTime(a: Attempt, now: number) {
  const id = a.config.ids[a.index];
  const r = a.responses[id];
  return {
    ...a,
    entered: now,
    responses: {
      ...a.responses,
      [id]: { ...r, ms: r.ms + (a.paused ? 0 : Math.max(0, now - a.entered)) },
    },
  };
}
export function pause(a: Attempt, now: number) {
  if (a.finished !== undefined || a.paused) return a;
  return { ...accountTime(a, Math.min(now, a.deadline ?? now)), paused: true };
}
export function resume(a: Attempt, now: number) {
  return a.paused && a.finished === undefined && !expired(a, now)
    ? { ...a, entered: now, paused: false }
    : a;
}
export function createAttempt(
  config: Configuration,
  id: string,
  now: number,
): Attempt {
  if (!config.ids.length || new Set(config.ids).size !== config.ids.length)
    throw new Error("Select unique questions.");
  return {
    id,
    config,
    started: now,
    entered: now,
    ...(config.minutes ? { deadline: now + config.minutes * 60000 } : {}),
    index: 0,
    responses: { [config.ids[0]]: { visited: true, ms: 0 } },
  };
}
export const expired = (a: Attempt, now: number) =>
  typeof a.deadline === "number" && now >= a.deadline;
export function questionRule(
  question: Question,
  scheme: Configuration["marking"],
): NonNullable<Question["marking"]> {
  return question.marking ?? scheme[question.kind];
}

export function outcome(
  question: ReviewedQuestion,
  value: string | undefined,
  scheme: Configuration["marking"],
): Outcome {
  if (typeof question.bonusMarks === "number" && question.answerVerification === "official") return "dropped";
  const keys =
    question.acceptedAnswers ?? (question.answer ? [question.answer] : []);
  if (question.gradingPending || keys.length === 0) return "pending";
  if (!value?.trim()) return "unattempted";
  const rule = questionRule(question, scheme);
  const correct =
    question.kind === "mcq"
      ? keys.includes(value)
      : validNumber(value, rule.integer) &&
        keys.some(
          (key) =>
            Math.abs(Number(value) - Number(key)) <=
            (rule.tolerance ?? 0) + Number.EPSILON,
        );
  return correct ? "correct" : "incorrect";
}
export function finish(
  a: Attempt,
  questions: ReviewedQuestion[],
  now: number,
): Attempt {
  if (a.finished !== undefined) return a;
  const finished = Math.min(now, a.deadline ?? now);
  const final = accountTime(a, finished);
  const byId = new Map(questions.map((question) => [question.id, question]));
  const rows = a.config.ids.map((id) => {
    const question = byId.get(id);
    if (!question) return {
      id, outcome: "pending" as const, marks: 0, ms: final.responses[id]?.ms ?? 0,
      answered: Boolean(final.responses[id]?.value), acceptedAnswersUsed: [],
    };
    const status = outcome(
      question,
      final.responses[id]?.value,
      a.config.marking,
    );
    return {
      id,
      outcome: status,
      marks:
        status === "dropped" ? question.bonusMarks! :
        status === "correct" || status === "incorrect"
          ? questionRule(question, a.config.marking)[status]
          : 0,
      ...(question.answerVerification && status !== "pending" ? {answerVerification: question.answerVerification} : {}),
      acceptedAnswersUsed: status === "pending" || status === "dropped" ? [] :
        question.acceptedAnswers ?? (question.answer ? [question.answer] : []),
      ...(status === "pending" || status === "dropped"
        ? { answered: Boolean(final.responses[id]?.value) }
        : {}),
      ms: final.responses[id]?.ms ?? 0,
    };
  });
  return {
    ...final,
    finished,
    result: {
      rows,
      marks: rows.reduce((sum, r) => sum + r.marks, 0),
      maximum: rows.reduce(
        (sum, row) =>
          sum +
          (row.outcome === "pending"
            ? 0
            : row.outcome === "dropped" ? row.marks : questionRule(byId.get(row.id)!, a.config.marking).correct),
        0,
      ),
    },
  };
}
export function response(
  a: Attempt,
  patch: { value?: string; review?: boolean; checked?: string },
  now: number,
  id = a.config.ids[a.index],
) {
  if (a.finished !== undefined || expired(a, now) || !a.config.ids.includes(id)) return a;
  return {
    ...a,
    responses: { ...a.responses, [id]: { ...(a.responses[id] ?? { ms: 0, visited: true }), ...patch } },
  };
}
export function wasAnswered(row: { outcome: Outcome; answered?: boolean }) {
  return (
    row.outcome === "correct" ||
    row.outcome === "incorrect" ||
    row.answered === true
  );
}

export function summarize(
  rows: { outcome: Outcome; marks: number; ms: number; answered?: boolean }[],
) {
  const correct = rows.filter((r) => r.outcome === "correct").length;
  const incorrect = rows.filter((r) => r.outcome === "incorrect").length;
  const graded = correct + incorrect;
  const attempted = rows.filter(wasAnswered).length;
  const pending = rows.filter((r) => r.outcome === "pending").length;
  return {
    correct,
    incorrect,
    attempted,
    graded,
    pending,
    unattempted: rows.filter((r) => !wasAnswered(r)).length,
    accuracy: graded ? Math.round((100 * correct) / graded) : 0,
    ms: rows.reduce((s, r) => s + r.ms, 0),
    marks: rows.reduce((s, r) => s + r.marks, 0),
  };
}
export function groupPerformance(
  rows: NonNullable<Attempt["result"]>["rows"],
  groupOf: (id: string) => string | undefined,
) {
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const group = groupOf(row.id);
    if (group) groups.set(group, [...(groups.get(group) ?? []), row]);
  }
  return [...groups].map(([name, values]) => ({ name, ...summarize(values) }));
}
export function selectQuestions(
  pool: string[],
  count: number,
  random = Math.random,
) {
  const unique = [...new Set(pool)];
  if (!Number.isInteger(count) || count < 1 || count > unique.length)
    throw new Error("Question count exceeds the available pool.");
  for (let i = unique.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [unique[i], unique[j]] = [unique[j], unique[i]];
  }
  return unique.slice(0, count);
}
