import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { questionImageUrls } from "../../components/assessment/QuestionContent";
import { api, usingApi } from "../../services/api";
import { loadQuestion } from "../../services/catalogue";
import type { Attempt, Question } from "../../types";

function key(owner: string, attempt: string, id: string) {
  return ["assessment-question", owner, attempt, id] as const;
}

function prompts(attempt: string, ids: string[], priority: "high" | "low", signal?: AbortSignal) {
  return api<Question[]>(
    "/api/attempts/" + attempt + "/questions?" + new URLSearchParams({ ids: ids.join(",") }),
    "GET", undefined, { priority, signal },
  );
}

function select(questions: Question[], id: string) {
  const question = questions.find((item) => item.id === id);
  if (!question) throw new Error("Question unavailable.");
  return question;
}

function imagePreloader() {
  const retained = new Map<string, HTMLImageElement>();
  const decoding = new Set<HTMLImageElement>();
  let upcoming = new Set<string>();

  function loadAvailable() {
    for (const url of upcoming) {
      if (decoding.size >= 2) break;
      if (retained.has(url)) continue;
      const image = new Image();
      image.fetchPriority = "low";
      retained.set(url, image);
      decoding.add(image);
      image.src = url;
      void image.decode().catch(() => {
        if (retained.get(url) === image) {
          retained.delete(url);
          upcoming.delete(url);
        }
      }).finally(() => {
        decoding.delete(image);
        loadAvailable();
      });
    }
  }

  return {
    update(current: Set<string>, next: Set<string>) {
      upcoming = new Set(next);
      for (const [url, image] of retained) {
        if (current.has(url) || upcoming.has(url)) continue;
        retained.delete(url);
        if (decoding.has(image)) image.removeAttribute("src");
      }
      loadAvailable();
    },
  };
}

export function useAttemptQuestion(owner: string, attempt: Attempt) {
  const client = useQueryClient();
  const { id: attemptId, index, finished } = attempt;
  const ids = attempt.config.ids;
  const id = ids[index];
  const images = useRef<ReturnType<typeof imagePreloader>>(null);
  if (!images.current) images.current = imagePreloader();
  const current = useQuery({
    queryKey: key(owner, attemptId, id),
    queryFn: ({ signal }) => usingApi
      ? prompts(attemptId, [id], "high", signal).then((items) => select(items, id))
      : loadQuestion(id),
    enabled: finished === undefined,
    gcTime: Infinity,
  });

  useEffect(() => {
    const preloader = images.current!;
    if (!current.data || finished !== undefined) {
      preloader.update(new Set(), new Set());
      return;
    }
    let active = true;
    const upcoming = ids.slice(index + 1, index + 3);
    const missing = upcoming.filter((id) => {
      const state = client.getQueryState(key(owner, attemptId, id));
      return !state?.data && (!state || state.fetchStatus === "idle");
    });
    let batch: Promise<Question[]> | undefined;
    const loads = upcoming.map((id) => client.fetchQuery({
      queryKey: key(owner, attemptId, id),
      gcTime: Infinity,
      queryFn: () => usingApi && missing.includes(id)
        ? (batch ??= prompts(attemptId, missing, "low")).then((items) => select(items, id))
        : loadQuestion(id),
    }));
    const currentUrls = questionImageUrls(current.data);
    const nextUrls = new Set<string>();
    function add(question: Question) {
      for (const url of questionImageUrls(question)) nextUrls.add(url);
    }
    for (const id of upcoming) {
      const cached = client.getQueryData<Question>(key(owner, attemptId, id));
      if (cached) add(cached);
    }
    preloader.update(currentUrls, nextUrls);
    for (const load of loads) {
      void load.then((question) => {
        if (!active) return;
        add(question);
        preloader.update(currentUrls, nextUrls);
      }).catch(() => undefined);
    }
    return () => { active = false; };
  }, [client, owner, attemptId, ids, index, finished, current.data]);
  useEffect(() => {
    const preloader = images.current!;
    return () => preloader.update(new Set(), new Set());
  }, []);
  return current;
}
