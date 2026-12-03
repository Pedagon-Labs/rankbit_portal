import { bank, chapters, papers } from "../mocks/catalogue";
import { api, usingApi } from "./api";
import type { CatalogueService } from "./contracts";
import type { Chapter, Paper, Question, ReviewedQuestion } from "../types";

export const usingLocalBank =
  !usingApi && import.meta.env.DEV && import.meta.env.MODE !== "mock";
type Summary = { papers: Paper[]; chapters: Chapter[]; questions: Question[] };
const mockReview = new Map(bank.map((q) => [q.id, q]));
const mockQuestions = bank.map(
  ({ answer: _answer, explanation: _explanation, ...q }) => q,
);
const mockQuestionById = new Map(mockQuestions.map((q) => [q.id, q]));
export const questionById = usingApi ? new Map<string, Question>() : new Map<string, Question>(mockQuestionById);
let summaryPromise: Promise<Summary> | undefined;

async function request<T>(path: string) {
  const response = await fetch("/__rankbit/" + path, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok)
    throw new Error(
      "Unable to load local question data (" + response.status + ").",
    );
  return (await response.json()) as T;
}
export function loadCatalogue() {
  if (!usingApi && !usingLocalBank)
    return Promise.resolve({ papers, chapters, questions: mockQuestions });
  summaryPromise ??= (usingApi ? api<Summary>("/api/catalogue") : request<Summary>("catalogue"))
    .then((summary) => {
      for (const question of summary.questions)
        questionById.set(question.id, question);
      return summary;
    })
    .catch((error) => {
      summaryPromise = undefined;
      throw error;
    });
  return summaryPromise;
}

async function fetchRows<T extends Question>(route: string, ids: string[]) {
  const unique = [...new Set(ids)];
  const local = unique.filter((id) => !mockReview.has(id));
  const rows: T[] = [];
  const batch = route === "keys" ? 75 : 12;
  for (let offset = 0; offset < local.length; offset += batch) {
    const params = new URLSearchParams(
      local.slice(offset, offset + batch).map((id) => ["id", id]),
    );
    rows.push(...(await request<T[]>(route + "?" + params)));
  }
  const byId = new Map(rows.map((row) => [row.id, row]));
  return unique
    .map((id) => (mockReview.get(id) as T | undefined) ?? byId.get(id))
    .filter((row): row is T => Boolean(row));
}

export const catalogue: CatalogueService = {
  listPapers: async () => (await loadCatalogue()).papers,
  listChapters: async () => (await loadCatalogue()).chapters,
  listQuestions: async () => (await loadCatalogue()).questions,
};
export const loadQuestion = (id: string) => {
  if (usingApi) return api<Question>("/api/questions/" + encodeURIComponent(id));
  const fixture = mockQuestionById.get(id);
  if (fixture) return Promise.resolve(fixture);
  return fetchRows<Question>("questions", [id]).then(([question]) => {
    if (!question) throw new Error("Question unavailable.");
    return question;
  });
};
export const loadReview = (id: string, attempt?: string) =>
  usingApi ? api<ReviewedQuestion>("/api/questions/" + encodeURIComponent(id) + "/review" +
    (attempt ? "?attempt=" + encodeURIComponent(attempt) : "")) :
  fetchRows<ReviewedQuestion>("review", [id]).then(([question]) => {
    if (!question) throw new Error("Question unavailable.");
    return question;
  });
export const loadKeys = (ids: string[]) =>
  fetchRows<ReviewedQuestion>("keys", ids);
