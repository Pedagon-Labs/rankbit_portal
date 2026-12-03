import { useQuery } from "@tanstack/react-query";
import {
  catalogue,
  loadCatalogue,
  loadQuestion,
  loadReview,
  questionById,
} from "../services/catalogue";
import type { Attempt } from "../types";
export const useCatalogue = (enabled = true) =>
  useQuery({ queryKey: ["catalogue"], queryFn: loadCatalogue, enabled });
export const useQuestion = (id: string, enabled = true) =>
  useQuery({
    queryKey: ["question", id],
    queryFn: () => loadQuestion(id),
    enabled,
  });
export const useReviewedQuestion = (id: string, enabled = true, attempt?: string) =>
  useQuery({
    queryKey: ["review", id, attempt],
    queryFn: () => loadReview(id, attempt),
    gcTime: 0,
    enabled,
  });
export const usePapers = () =>
  useQuery({ queryKey: ["papers"], queryFn: catalogue.listPapers });
export const useChapters = () =>
  useQuery({ queryKey: ["chapters"], queryFn: catalogue.listChapters });
export const useQuestions = () =>
  useQuery({ queryKey: ["questions"], queryFn: catalogue.listQuestions });
export const rowsOf = (attempts: Attempt[]) =>
  attempts.flatMap((a) => a.result?.rows ?? []);
export const chapterOf = (id: string) => questionById.get(id)?.chapter;
export const subjectOf = (id: string) => questionById.get(id)?.subject;
export const localDay = (value: number) =>
  new Date(value - new Date(value).getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
export const rangeMatch = (value: number, from: string, to: string) => {
  const day = localDay(value);
  return (!from || day >= from) && (!to || day <= to);
};
