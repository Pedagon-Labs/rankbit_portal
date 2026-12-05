import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  createAttempt,
  finish,
  response,
  transition,
} from "../features/assessment/engine";
import { loadKeys } from "../services/catalogue";
import { api, ApiError, apiNow, signOutApiSession, usingApi } from "../services/api";
import type { Attempt, Configuration, Subscription, User } from "../types";

type Profile = {
  user: User;
  attempts: Attempt[];
  bookmarks: string[];
  subscription?: Subscription;
  onboardingRequired?: boolean;
};
type Portal = {
  active?: string;
  profiles: Record<string, Profile>;
  theme: "light" | "dark" | "system";
  issue?: string;
  restoring: boolean;
  clerkSignedIn: boolean;
  linkRequired: boolean;
  saveStatus: Record<string, "pending" | "failed">;
  setTheme: (theme: Portal["theme"]) => void;
  login: (user: User) => void;
  logout: () => void;
  start: (config: Configuration) => Promise<string | undefined>;
  updateAttempt: (id: string, transform: (a: Attempt) => Attempt) => void;
  bookmark: (id: string) => void;
  subscription: (value: Subscription) => void;
};
export const usePortal = create<Portal>()(
  persist(
    (set) => ({
      profiles: {},
      theme: "light",
      restoring: usingApi,
      clerkSignedIn: false,
      linkRequired: false,
      saveStatus: {},
      setTheme: (theme) => set({ theme }),
      login: (user) =>
        set((s) => ({
          active: user.id,
          profiles: {
            ...s.profiles,
            [user.id]: s.profiles[user.id]
              ? { ...s.profiles[user.id], user }
              : { user, attempts: [], bookmarks: [] },
          },
        })),
      logout: () => {
        if (!usingApi) return set({ active: undefined });
        void signOutApiSession().catch(showIssue);
      },
      start: async (config) => {
        try {
          const attempt = usingApi
            ? await api<Attempt>("/api/attempts", "POST", config)
            : createAttempt(config, crypto.randomUUID(), Date.now());
          edit((p) => ({ ...p, attempts: [attempt, ...p.attempts] }));
          set({ issue: undefined });
          return attempt.id;
        } catch (error) {
          showIssue(error);
        }
      },
      updateAttempt: (id, transform) =>
        edit((p) => ({
          ...p,
          attempts: p.attempts.map((a) => (a.id === id ? transform(a) : a)),
        })),
      bookmark: (id) => {
        const initial = profile();
        if (!initial) return;
        const saved = initial.bookmarks.includes(id);
        if (usingApi) {
          void api<string[]>(
            "/api/bookmarks/" + encodeURIComponent(id),
            "PATCH",
            { saved: !saved },
          )
            .then((bookmarks) =>
              edit((p) => ({ ...p, bookmarks }), initial.user.id),
            )
            .catch(showIssue);
        } else
          edit((p) => ({
            ...p,
            bookmarks: saved
              ? p.bookmarks.filter((x) => x !== id)
              : [...p.bookmarks, id],
          }));
      },
      subscription: (subscription) => {
        if (usingApi) {
          const owner = profile()?.user.id;
          void api<Subscription>("/api/trial", "POST")
            .then((subscription) =>
              edit((p) => ({ ...p, subscription }), owner),
            )
            .catch(showIssue);
        } else edit((p) => ({ ...p, subscription }));
      },
    }),
    {
      name: usingApi ? "rankbit-appearance-v1" : "rankbit-local-v1",
      partialize: ({ active, profiles, theme }) =>
        usingApi ? { theme } : { active, profiles, theme },
    },
  ),
);

function current(state: Portal) {
  return state.active ? state.profiles[state.active] : undefined;
}
function profile() {
  return current(usePortal.getState());
}
function edit(
  fn: (p: Profile) => Profile,
  owner = usePortal.getState().active,
) {
  usePortal.setState((s) =>
    owner && s.profiles[owner]
      ? { profiles: { ...s.profiles, [owner]: fn(s.profiles[owner]) } }
      : s,
  );
}
export function useProfile() {
  return usePortal(current);
}
export async function refreshAccess(owner: string, signal?: AbortSignal) {
  const { subscription } = await api<{ subscription?: Subscription }>("/api/access", "GET", undefined, { signal });
  if (!signal?.aborted) edit((p) => ({ ...p, subscription }), owner);
}
export async function completeOnboarding(input: {
  name: string;
  studentClass: string;
  classOther?: string;
}) {
  const owner = usePortal.getState().active;
  const updated = await api<Profile>("/api/onboarding", "POST", input);
  edit(() => updated, owner);
}
export function resetClerkProfile(signedIn: boolean) {
  usePortal.setState({
    active: undefined, profiles: {}, clerkSignedIn: signedIn,
    linkRequired: false, issue: undefined, restoring: signedIn,
  });
  if (!signedIn) storeQueue();
}
export async function restoreProfile() {
  if (!usingApi || !usePortal.getState().clerkSignedIn) return;
  usePortal.setState({ restoring: true, issue: undefined });
  let obsolete = false;
  try {
    const p = await api<Profile>("/api/profile");
    const attempts = recoverSaves(p);
    usePortal.setState({ active: p.user.id, linkRequired: false, profiles: {
      [p.user.id]: { ...p, attempts },
    } });
    storeQueue();
    retrySaves();
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      obsolete = true;
      return;
    }
    if (error instanceof ApiError && error.code === "LEGACY_ACCOUNT_LINK_REQUIRED") {
      usePortal.setState({ linkRequired: true });
      return;
    }
    if (!(error instanceof ApiError && error.status === 401)) {
      showIssue(error);
      throw error;
    }
    usePortal.setState({ active: undefined, profiles: {} });
    storeQueue();
  } finally {
    if (!obsolete) usePortal.setState({ restoring: false });
  }
}
export function showIssue(error: unknown) {
  if (error instanceof DOMException && error.name === "AbortError") return;
  if (
    error instanceof ApiError &&
    error.status === 401 &&
    usePortal.getState().active
  ) {
    usePortal.setState({ active: undefined, profiles: {} });
  }
  usePortal.setState({
    issue:
      error instanceof Error
        ? error.message
        : "The request could not be saved.",
  });
}
export async function saveProfile(user: User) {
  if (!usingApi) return usePortal.getState().login(user);
  const { name, target, practiceTimer } = user;
  const saved = await api<User>("/api/profile", "PATCH", {
    name,
    target,
    practiceTimer: !!practiceTimer,
  });
  edit((p) => ({ ...p, user: saved }), user.id);
}

type Change =
  | { index: number }
  | {
      questionId: string;
      value?: string | null;
      review?: boolean;
      check?: true;
    };
type Operation = Change & { writer: string; sequence: number };
type Queue = {
  owner: string;
  writer: string;
  sequence: number;
  items: Operation[];
  running?: Promise<void>;
  retry?: ReturnType<typeof setTimeout>;
  failures: number;
};
const queues = new Map<string, Queue>();
const submissions = new Map<string, Promise<void>>();
const retryAfter = new Map<string, number>();
const storageKey = "rankbit-pending-assessment-saves";
function storeQueue() {
  try {
    const pending = [...queues].filter(([, queue]) => queue.items.length)
      .map(([id, { owner, writer, sequence, items }]) => [id, { owner, writer, sequence, items }]);
    if (pending.length) sessionStorage.setItem(storageKey, JSON.stringify(pending));
    else sessionStorage.removeItem(storageKey);
  } catch {
    // Keep saving from memory when browser storage is unavailable.
  }
}

usePortal.subscribe((state, previous) => {
  if (!previous.active || state.active === previous.active) return;
  for (const [id, queue] of queues) {
    if (queue.owner === state.active) continue;
    clearTimeout(queue.retry);
    queues.delete(id);
  }
  storeQueue();
  usePortal.setState({ saveStatus: {} });
});

function recoverSaves(profile: Profile) {
  let pending: Map<string, Queue>;
  try {
    pending = new Map(JSON.parse(sessionStorage.getItem(storageKey) ?? "[]"));
  } catch {
    return profile.attempts;
  }
  return profile.attempts.map((attempt) => {
    const queue = queues.get(attempt.id) ?? pending.get(attempt.id);
    if (!queue || queue.owner !== profile.user.id || attempt.finished !== undefined)
      return attempt;
    const recovered = { ...queue, failures: 0 };
    if (!queues.has(attempt.id)) queues.set(attempt.id, recovered);
    const now = apiNow();
    return queue.items.reduce((current, item) => {
      if ("index" in item) return transition(current, item.index, now);
      return response(current, {
        ...(item.value !== undefined ? { value: item.value ?? undefined, checked: undefined } : {}),
        ...(item.review !== undefined ? { review: item.review } : {}),
      }, now, item.questionId);
    }, attempt);
  });
}

function setSaveStatus(id: string, status?: "pending" | "failed") {
  usePortal.setState(({ saveStatus }) => {
    const next = { ...saveStatus };
    if (status) next[id] = status;
    else delete next[id];
    return { saveStatus: next };
  });
}

async function flushAttempt(id: string) {
  const queue = queues.get(id);
  if (!queue?.items.length || queue.owner !== usePortal.getState().active) return;
  if (queue.running) return queue.running;
  clearTimeout(queue.retry);
  queue.retry = undefined;
  setSaveStatus(id, "pending");
  queue.running = (async () => {
    while (queue.items.length && queues.get(id) === queue) {
      const next = await api<Attempt>(
        "/api/attempts/" + id,
        "PATCH",
        queue.items[0],
      );
      if (queues.get(id) !== queue) return;
      queue.items.shift();
      queue.failures = 0;
      if (next.finished !== undefined) queue.items.length = 0;
      storeQueue();
      if (!queue.items.length) {
        edit(
          (p) => ({
            ...p,
            attempts: p.attempts.map((a) => (a.id === id ? { ...next, config: a.config } : a)),
          }),
          queue.owner,
        );
        setSaveStatus(id);
        if (next.finished !== undefined) queues.delete(id);
      }
    }
  })().catch((error) => {
    if (queues.get(id) !== queue) throw error;
    if (error instanceof ApiError && error.status === 401) {
      showIssue(error);
      throw error;
    }
    setSaveStatus(id, "failed");
    const transient = !(error instanceof ApiError) ||
      error.status === 409 || error.status === 429 || error.status >= 500;
    if (transient && navigator.onLine) {
      const delay = Math.min(30_000, 1000 * 2 ** Math.min(queue.failures++, 5));
      queue.retry = setTimeout(() => retryAttemptSave(id), delay + Math.random() * 250);
    }
    throw error;
  }).finally(() => {
    queue.running = undefined;
  });
  return queue.running;
}
function queueChange(id: string, input: Change) {
  const owner = usePortal.getState().active;
  if (!owner) return;
  const queue = queues.get(id) ?? {
    owner, items: [], writer: crypto.randomUUID(), sequence: 0, failures: 0,
  };
  queues.set(id, queue);
  const tail = queue.items.at(-1);
  // Keep the in-flight operation immutable and collapse only unsent value edits.
  if (queue.items.length > (queue.running ? 1 : 0) &&
      tail && "questionId" in tail && "questionId" in input &&
      tail.questionId === input.questionId && tail.value !== undefined &&
      input.value !== undefined && tail.review === undefined && input.review === undefined &&
      !tail.check && !input.check)
    queue.items.pop();
  queue.items.push({ ...input, writer: queue.writer, sequence: ++queue.sequence });
  storeQueue();
  if (!queue.retry && !queue.failures && navigator.onLine) retryAttemptSave(id);
  else if (!navigator.onLine && !queue.running) setSaveStatus(id, "failed");
}
export function retryAttemptSave(id: string) {
  void flushAttempt(id).catch(() => undefined);
}
export function retrySaves() {
  for (const id of queues.keys()) retryAttemptSave(id);
}
export async function openTimedAttempt(id: string, visit: string) {
  const p = profile();
  const attempt = p?.attempts.find(a => a.id === id);
  if (!p || !attempt || attempt.finished !== undefined) return;
  if (!usingApi) {
    if (attempt.workspaceVisit && attempt.workspaceVisit !== visit) await submit(id);
    else usePortal.getState().updateAttempt(id, a => ({ ...a, workspaceVisit: visit }));
    return;
  }
  await flushAttempt(id);
  if (profile()?.user.id !== p.user.id) return;
  const opened = await api<Attempt>("/api/attempts/" + id + "/open", "POST", { visit });
  edit(current => ({
    ...current,
    attempts: current.attempts.map(a => a.id === id ? opened : a),
  }), p.user.id);
}

export function submitOnPageExit(id: string) {
  if (!usingApi) {
    void submit(id).catch(() => undefined);
    return;
  }
  if (submissions.has(id) || queues.get(id)?.items.length) return;
  void api<Attempt>("/api/attempts/" + id + "/submit", "POST", undefined, { keepalive: true })
    .catch(() => undefined);
}
export function move(id: string, n: number) {
  const a = profile()?.attempts.find((a) => a.id === id);
  if (!a || a.index === n || submissions.has(id)) return;
  usePortal.getState().updateAttempt(id, (a) => transition(a, n, apiNow()));
  if (usingApi) queueChange(id, { index: n });
}
export function saveResponse(
  id: string,
  questionId: string,
  patch: Parameters<typeof response>[1],
) {
  if (submissions.has(id)) return;
  const state = usePortal.getState();
  if (!usingApi)
    return state.updateAttempt(id, (a) =>
      response(a, patch, Date.now(), questionId),
    );
  const a = current(state)?.attempts.find((a) => a.id === id);
  if (
    !a ||
    a.finished ||
    !a.config.ids.includes(questionId) ||
    (typeof a.deadline === "number" && a.deadline <= apiNow())
  )
    return;
  const change: Change = { questionId };
  if ("value" in patch) change.value = patch.value ?? null;
  if (patch.review !== undefined) change.review = patch.review;
  if (patch.checked !== undefined) change.check = true;
  if (!change.check)
    state.updateAttempt(id, (a) => response(a, patch, apiNow(), questionId));
  queueChange(id, change);
}
export function submitExpired(id: string, now: number) {
  if (submissions.has(id) || (retryAfter.get(id) ?? 0) > now) return;
  void submit(id, true).then(
    () => retryAfter.delete(id),
    () => retryAfter.set(id, apiNow() + 15000),
  );
}
export function submit(id: string, automatic = false): Promise<void> {
  const existing = submissions.get(id);
  if (existing) return existing;
  const p = profile();
  const a = p?.attempts.find((a) => a.id === id);
  if (!p || !a || a.finished !== undefined) return Promise.resolve();
  const now = Date.now();
  const completion = usingApi
    ? flushAttempt(id).catch((error) => {
        if (!automatic) throw error;
      }).then(() => {
        if (profile()?.user.id !== p.user.id) throw new Error("Sign in to continue.");
        return automatic
          ? api<Attempt>("/api/attempts/" + id)
          : api<Attempt>("/api/attempts/" + id + "/submit", "POST");
      })
    : loadKeys(a.config.ids).then((questions) => finish(a, questions, now));
  const task = completion
    .then((completed) => {
      if (profile()?.user.id !== p.user.id) return;
      if (completed.finished !== undefined) {
        clearTimeout(queues.get(id)?.retry);
        queues.delete(id);
        storeQueue();
        setSaveStatus(id);
      }
      edit(
        (p) => ({
          ...p,
          attempts: p.attempts.map((a) => (a.id === id ? completed : a)),
        }),
        p.user.id,
      );
    })
    .finally(() => submissions.delete(id));
  submissions.set(id, task);
  return task;
}
