import { randomUUID } from "node:crypto";
import {
  createAttempt,
  finish,
  questionRule,
  transition,
  validNumber,
} from "../src/features/assessment/engine.ts";

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const noAttempt = () => new HttpError(404, "Assessment unavailable.");
export const publicAttempt = (attempt) => {
  const { deadline, result, config, workspaceVisit: _workspaceVisit, ...base } = attempt;
  const { minutes, ...configuration } = config;
  return {
    ...base,
    config: { ...configuration, ...(typeof minutes === "number" ? { minutes } : {}) },
    ...(typeof deadline === "number" ? { deadline } : {}),
    ...(result ? {result: {...result, rows: result.rows.map(({acceptedAnswersUsed, ...row})=>row)}} : {}),
  };
};
const reviewed = (doc) => ({
  ...doc.meta,
  html: doc.html,
  options: doc.options,
  optionLabels: doc.optionLabels,
  answer: doc.acceptedAnswers[0] ?? "",
  acceptedAnswers: doc.acceptedAnswers,
  ...(doc.showExplanation ? { explanationHtml: doc.explanationHtml } : {}),
});
export const publicQuestion = ({ meta, html, options, optionLabels }) => ({
  ...meta,
  html,
  options,
  optionLabels,
});
const projection = { meta: 1, acceptedAnswers: 1 };
export const promptProjection = {
  _id: 0,
  html: 1,
  options: 1,
  optionLabels: 1,
  "meta.id": 1,
  "meta.subject": 1,
  "meta.chapter": 1,
  "meta.year": 1,
  "meta.kind": 1,
  "meta.multiple": 1,
  "meta.gradingPending": 1,
  "meta.gradingMode": 1,
  "meta.answerVerification": 1,
  "meta.bonusMarks": 1,
  "meta.syllabus": 1,
  "meta.marking": 1,
  "meta.assets": 1,
};

export function attemptService(db) {
  const attempts = db.collection("attempts");
  const questions = db.collection("questions");
  const bank = db.collection("catalogue");
  const owned = (owner, id) => ({ _id: id, owner });
  const now = () => Date.now();
  async function mutate(owner, id, change, operation) {
    for (let i = 0; i < 8; i++) {
      const doc = await attempts.findOne(owned(owner, id));
      if (!doc) throw noAttempt();
      const writer = operation?.writer;
      if (writer && (doc.saveSequences?.[writer] ?? 0) >= operation.sequence)
        return doc.attempt;
      const next = await change(doc.attempt);
      if (next === doc.attempt) return next;
      const updated = await attempts.updateOne(
        { ...owned(owner, id), version: doc.version },
        {
          $set: {
            attempt: next,
            ...(writer && { ["saveSequences." + writer]: operation.sequence }),
          },
          $inc: { version: 1 },
        },
      );
      if (updated.matchedCount) return next;
    }
    throw new HttpError(409, "Assessment changed. Try again.");
  }
  async function complete(attempt, at) {
    if (attempt.finished !== undefined) return attempt;
    const docs = await questions
      .find({ _id: { $in: attempt.config.ids } }, { projection })
      .toArray();
    return finish(attempt, docs.map(reviewed), at);
  }
  async function finalizeExpired(owner) {
    const docs = await attempts
      .find(
        {
          owner,
          "attempt.finished": { $exists: false },
          "attempt.deadline": { $type: "number", $lte: now() },
        },
        { projection: { _id: 1 } },
      )
      .toArray();
    for (const doc of docs)
      await mutate(owner, doc._id, (a) => complete(a, now()));
  }
  async function checkReviewAvailability(owner, id, checkedPracticeId) {
    const active = await attempts.findOne(
      {
        owner,
        "attempt.finished": { $exists: false },
        "attempt.deadline": { $gt: now() },
        ...(checkedPracticeId && {
          $nor: [{ _id: checkedPracticeId, "attempt.config.mode": "practice" }],
        }),
        "attempt.config.ids": id,
      },
      { projection: { _id: 1 } },
    );
    if (active)
      throw new HttpError(403, "Submit the timed assessment before reviewing this question.");
  }
  async function questionReview(id) {
    const doc = await questions.findOne({ _id: id });
    if (!doc) throw new HttpError(404, "Question unavailable.");
    return reviewed(doc);
  }
  function validResponse(doc, value, config) {
    if (value === null) return undefined;
    if (!doc) throw new HttpError(400, "Question unavailable.");
    if (doc.meta.kind === "numerical") {
      if (!validNumber(value, questionRule(doc.meta, config.marking).integer))
        throw new HttpError(400, "Invalid numerical answer.");
      return value.trim();
    }
    const values = value.split(",");
    if (
      (!doc.meta.multiple && values.length !== 1) ||
      values.some((v) => !/^[0-3]$/.test(v)) ||
      new Set(values).size !== values.length
    )
      throw new HttpError(400, "Invalid answer choice.");
    return values.sort().join(",");
  }
  return {
    async start(user, input, access) {
      const at = now();
      if (!access || access.expiry <= at)
        throw new HttpError(403, "Activate a trial or pass to start an assessment.");
      const catalogue = await bank.findOne(
        { _id: "current" },
        { projection: { papers: 1, chapters: 1 } },
      );
      if (!catalogue)
        throw new HttpError(503, "The question bank is not ready.");
      const rules = {
        mcq: { correct: 4, incorrect: -1 },
        numerical: { correct: 4, incorrect: -1 },
      };
      let config;
      if (input.source === "paper") {
        const paper = catalogue.papers.find((p) => p.id === input.sourceId);
        if (!paper) throw new HttpError(404, "Paper unavailable.");
        const date = new Intl.DateTimeFormat("en-IN", {
          dateStyle: "medium",
          timeZone: "UTC",
        }).format(new Date(paper.date));
        config = {
          title: "JEE Main · " + date + " · Shift " + paper.shift,
          source: "paper",
          sourceId: paper.id,
          mode: input.mode,
          ids: paper.questionIds,
          marking: paper.marking,
          minutes:
            input.mode === "exam" || input.minutes ? paper.minutes : undefined,
        };
      } else {
        const docs = await questions
          .find({ _id: { $in: input.ids } }, { projection: { meta: 1 } })
          .toArray();
        if (!input.ids.length || docs.length !== input.ids.length)
          throw new HttpError(400, "Select unique available questions.");
        const chapter = catalogue.chapters.find((c) => c.id === input.sourceId);
        if (
          input.sourceId &&
          (!chapter || docs.some((doc) => doc.meta.chapter !== chapter.id))
        )
          throw new HttpError(
            400,
            "Questions do not match the selected chapter.",
          );
        config = {
          title:
            input.source === "custom"
              ? "Custom test"
              : (chapter?.name ?? "Chapter practice"),
          source: input.source,
          sourceId: input.sourceId,
          mode: input.source === "custom" ? "exam" : "practice",
          ids: input.ids,
          marking: rules,
          minutes: input.minutes,
        };
      }
      const a = createAttempt(config, randomUUID(), at);
      if (typeof a.deadline === "number") a.workspaceVisit = null;
      await attempts.insertOne({
        _id: a.id,
        owner: user._id,
        version: 0,
        attempt: a,
      });
      return publicAttempt(a);
    },
    async list(owner) {
      await finalizeExpired(owner);
      return (
        await attempts.find({ owner }).sort({ "attempt.started": -1 }).toArray()
      ).map((doc) => publicAttempt(doc.attempt));
    },
    async get(owner, id) {
      const doc = await attempts.findOne(owned(owner, id));
      if (!doc) throw noAttempt();
      if (
        !doc.attempt.finished &&
        typeof doc.attempt.deadline === "number" &&
        doc.attempt.deadline <= now()
      )
        return publicAttempt(
          await mutate(owner, id, (a) => complete(a, now())),
        );
      return publicAttempt(doc.attempt);
    },
    async open(owner, id, visit) {
      return publicAttempt(await mutate(owner, id, (attempt) => {
        if (attempt.finished !== undefined || typeof attempt.deadline !== "number")
          return attempt;
        const at = now();
        if (at >= attempt.deadline || (attempt.workspaceVisit !== null && attempt.workspaceVisit !== visit))
          return complete(attempt, at);
        if (attempt.workspaceVisit === visit) return attempt;
        return { ...attempt, workspaceVisit: visit };
      }));
    },
    async prompts(owner, id, ids) {
      const doc = await attempts.findOne(owned(owner, id), {
        projection: { "attempt.config.ids": 1 },
      });
      if (!doc || ids.some((questionId) => !doc.attempt.config.ids.includes(questionId)))
        throw noAttempt();
      const docs = await questions.find({ _id: { $in: ids } }, {
        projection: promptProjection,
      }).toArray();
      return docs.map(publicQuestion);
    },
    async change(owner, id, input) {
      const at = now();
      return publicAttempt(
        await mutate(owner, id, async (a) => {
          if (a.finished !== undefined) return a;
          if (typeof a.deadline === "number" && a.deadline <= at)
            return complete(a, at);
          if (input.index !== undefined) return transition(a, input.index, at);
          if (!a.config.ids.includes(input.questionId))
            throw new HttpError(400, "Question is outside this assessment.");
          const old = a.responses[input.questionId] ?? { visited: true, ms: 0 };
          const patch = {};
          if (input.value !== undefined) {
            const doc = input.value === null ? undefined : await questions.findOne(
              { _id: input.questionId },
              { projection: { meta: 1 } },
            );
            patch.value = validResponse(doc, input.value, a.config);
            patch.checked = undefined;
          }
          if (input.review !== undefined) patch.review = input.review;
          if (
            input.check === true &&
            a.config.mode === "practice" &&
            old.value !== undefined
          )
            patch.checked = old.value;
          return {
            ...a,
            responses: {
              ...a.responses,
              [input.questionId]: { ...old, ...patch },
            },
          };
        }, input),
      );
    },
    async submit(owner, id) {
      return publicAttempt(await mutate(owner, id, (a) => complete(a, now())));
    },
    async practiceReview(owner, id) {
      await checkReviewAvailability(owner, id);
      const question = await questionReview(id);
      if (question.gradingPending) {
        const { explanationHtml, ...prompt } = question;
        return { ...prompt, answer: "", acceptedAnswers: [] };
      }
      return question;
    },
    async review(owner, id, attemptId) {
      await finalizeExpired(owner);
      // The explicit attempt may use its existing check-answer workflow below.
      // Archived reviews and every other attempt remain subject to the lock.
      await checkReviewAvailability(owner, id, attemptId);
      const condition = { owner, "attempt.config.ids": id };
      const doc = attemptId
        ? await attempts.findOne({ ...condition, _id: attemptId })
        : await attempts.findOne(
            { ...condition, "attempt.finished": { $exists: true } },
            { sort: { "attempt.finished": -1 } },
          );
      const a = doc?.attempt;
      if (
        !a ||
        (!a.finished &&
          (a.config.mode !== "practice" ||
            !a.responses[id]?.checked ||
            a.responses[id].checked !== a.responses[id]?.value))
      )
        throw new HttpError(
          403,
          "Submit the assessment or check your practice answer first.",
        );
      const result = await questionReview(id);
      const archived = a.result?.rows.find(
        (row) => row.id === id,
      )?.acceptedAnswersUsed;
      if (archived !== undefined) {
        result.acceptedAnswers = archived;
        result.answer = archived[0] ?? "";
      }
      return result;
    },
  };
}
