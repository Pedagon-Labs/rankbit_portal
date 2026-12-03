import test from "node:test";
import assert from "node:assert/strict";
import {
  createAttempt,
  defaultMarking,
  expired,
  finish,
  groupPerformance,
  pause,
  resume,
  response,
  selectQuestions,
  summarize,
  transition,
  validNumber,
} from "../src/features/assessment/engine.ts";
import type { Configuration, ReviewedQuestion } from "../src/types/index.ts";
const config: Configuration = {
  title: "Sample",
  source: "paper",
  mode: "exam",
  ids: ["a", "b", "c"],
  minutes: 1,
  marking: {
    ...defaultMarking,
    numerical: { correct: 4, incorrect: 0, tolerance: 0.01 },
  },
};
const questions: ReviewedQuestion[] = [
  {
    id: "a",
    subject: "Physics",
    kind: "mcq",
    chapter: "motion",
    year: 2026,
    html: "Prompt",
    options: ["First", "Second"],
    answer: "0",
  },
  {
    id: "b",
    subject: "Physics",
    kind: "numerical",
    chapter: "motion",
    year: 2026,
    html: "Prompt",
    answer: "-1.25",
  },
  {
    id: "c",
    subject: "Mathematics",
    kind: "numerical",
    year: 2026,
    html: "Prompt",
    answer: "2",
  },
];
const start = () => createAttempt(config, "attempt", 1000);
test("selection, clearing and review state persist independently", () => {
  let a = response(start(), { value: "0", review: true }, 1100);
  assert.equal(a.responses.a.value, "0");
  a = response(a, { value: undefined }, 1200);
  assert.equal(a.responses.a.value, undefined);
  assert.equal(a.responses.a.review, true);
  assert.equal(response(a, { review: false }, 1300).responses.a.review, false);
});
test("accepts negative and decimal numbers and respects integer rules", () => {
  for (const value of ["-3", "+.5", "2.", "-1.25"])
    assert.equal(validNumber(value), true);
  for (const value of ["", "-", "2e2", "1,5", "Infinity", "-1.25.1"])
    assert.equal(validNumber(value), false);
  assert.equal(validNumber("-2.5", true), false);
  assert.equal(validNumber("-2", true), true);
});
test("navigation records visit and question time", () => {
  const a = transition(start(), 1, 2500);
  assert.equal(a.index, 1);
  assert.equal(a.responses.a.ms, 1500);
  assert.equal(a.responses.b.visited, true);
  assert.equal(transition(a, 999, 4000).index, 2);
  assert.equal(transition(a, -999, 4000).index, 0);
});
test("restored deadlines expire at the original time and lock edits", () => {
  const a = JSON.parse(JSON.stringify(response(start(), { value: "0" }, 1500)));
  assert.equal(a.responses.a.value, "0");
  assert.equal(expired(a, 60999), false);
  assert.equal(expired(a, 61000), true);
  assert.equal(response(a, { value: "1" }, 61000), a);
  assert.equal(transition(a, 2, 61000), a);
  const submitted = finish(a, questions, 80000);
  assert.equal(submitted.finished, 61000);
  assert.equal(submitted.result?.rows[0].ms, 60000);
  assert.equal(finish(submitted, questions, 81000), submitted);
});
test("paper-specific grading, maximum and accuracy exclude blanks", () => {
  let a = response(start(), { value: "1" }, 1500);
  a = transition(a, 1, 2000);
  a = response(a, { value: "-1.245" }, 2100);
  const result = finish(a, questions, 4000).result!;
  assert.equal(result.marks, 3);
  assert.equal(result.maximum, 12);
  assert.deepEqual(summarize(result.rows), {
    correct: 1,
    incorrect: 1,
    attempted: 2,
    graded: 2,
    pending: 0,
    unattempted: 1,
    accuracy: 50,
    ms: 3000,
    marks: 3,
  });
  assert.deepEqual(
    groupPerformance(
      result.rows,
      (id) => questions.find((q) => q.id === id)?.chapter,
    ),
    [
      {
        name: "motion",
        correct: 1,
        incorrect: 1,
        attempted: 2,
        graded: 2,
        pending: 0,
        unattempted: 0,
        accuracy: 50,
        ms: 3000,
        marks: 3,
      },
    ],
  );
  assert.equal(
    finish(
      response(transition(start(), 2, 2000), { value: "1" }, 2100),
      questions,
      4000,
    ).result?.rows[2].marks,
    0,
  );
});
test("time spent excludes time outside the workspace while the deadline continues", () => {
  const waiting = pause(start(), 2000);
  const restored = resume(JSON.parse(JSON.stringify(waiting)), 12000);
  assert.equal(restored.deadline, 61000);
  assert.equal(finish(restored, questions, 14000).result?.rows[0].ms, 3000);
  assert.equal(finish(waiting, questions, 61000).result?.rows[0].ms, 1000);
});
test("pending keys are excluded and supplied numerical alternatives receive credit", () => {
  const previous = response(start(), { value: "0" }, 1500);
  const next = response(transition(previous, 1, 2000), { value: "0.2" }, 2500);
  const records = [
    { ...questions[0], answer: "", acceptedAnswers: [], gradingPending: true },
    {
      ...questions[1],
      answer: "0",
      acceptedAnswers: ["0", "0.20"],
      marking: { correct: 3, incorrect: -2, integer: false },
    },
    questions[2],
  ];
  const result = finish(next, records, 3000).result!;
  assert.deepEqual(
    result.rows.map((r) => r.outcome),
    ["pending", "correct", "unattempted"],
  );
  assert.equal(result.maximum, 7);
  assert.equal(result.marks, 3);
  assert.equal(summarize(result.rows).attempted, 2);
  assert.equal(summarize(result.rows).accuracy, 100);
});
test("official dropped MCQs earn bonus marks unanswered, with alternatives graded independently", () => {
  const dropped = {...questions[0], gradingMode:"verified_bonus", answer:"", acceptedAnswers:[], bonusMarks:4, answerVerification:"official" as const};
  const alternative = {...questions[0], id:"b", gradingMode:"multiple_accepted", answer:"0", acceptedAnswers:["0","3"], answerVerification:"official" as const};
  for (const choice of ["0","3","0,3"]) {
    const a = response(transition(start(),1,2000), {value:choice},2500);
    const result = finish(a,[dropped,alternative,questions[2]],3000).result!;
    assert.equal(result.rows[0].outcome,"dropped");
    assert.equal(result.rows[0].marks,4);
    assert.equal(result.maximum,12);
    assert.equal(result.marks,choice.includes(",") ? 3 : 8);
    assert.equal(summarize(result.rows).graded,1);
  }
});
test("a retired question preserves the response and does not block submission", () => {
  const a = response(start(), {value: "0"}, 1500);
  const result = finish(a, questions.slice(1), 2000).result!;
  assert.equal(result.maximum, 8);
  assert.equal(result.rows[0].outcome, "pending");
  assert.equal(result.rows[0].answered, true);
  assert.deepEqual(result.rows[0].acceptedAnswersUsed, []);
});

test("custom selection deduplicates and rejects oversized requests", () => {
  const selected = selectQuestions(["a", "b", "a", "c"], 3, () => 0);
  assert.deepEqual(new Set(selected), new Set(["a", "b", "c"]));
  assert.throws(() => selectQuestions(["a", "a"], 2));
  assert.throws(() => selectQuestions(["a"], 0));
});
