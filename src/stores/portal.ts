import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  createAttempt,
  finish,
  response,
  transition,
} from "../features/assessment/engine";
import { loadKeys } from "../services/catalogue";
import { api, ApiError, apiNow, usingApi } from "../services/api";
import type { Attempt, Configuration, Subscription, User } from "../types";

type Profile = {
  user: User;
  attempts: Attempt[];
  bookmarks: string[];
  subscription?: Subscription;
  checkoutStatus?: "pending" | "failed" | "success";
};
type Portal = {
  active?: string;
  profiles: Record<string, Profile>;
  theme: "light" | "dark" | "system";
  issue?: string;
  restoring: boolean;
  setTheme: (theme: Portal["theme"]) => void;
  login: (user: User) => void;
  logout: () => void;
  start: (config: Configuration) => Promise<string | undefined>;
  updateAttempt: (id: string, transform: (a: Attempt) => Attempt) => void;
  bookmark: (id: string) => void;
  subscription: (value: Subscription) => void;
  checkout: (value: Subscription) => void;
};
export const usePortal = create<Portal>()(
  persist(
    (set) => ({
      profiles: {},
      theme: "light",
      restoring: usingApi,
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
        void api("/api/auth/logout", "POST")
          .then(() => {
            queues.clear();
            set({ active: undefined, profiles: {}, issue: undefined });
          })
          .catch(showIssue);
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
      checkout: (subscription) => {
        if (usingApi) {
          const owner = profile()?.user.id;
          if (subscription.payment)
            void api<{ status: Profile["checkoutStatus"] }>(
              "/api/checkout",
              "POST",
              { status: subscription.payment },
            )
              .then(({ status }) =>
                edit((p) => ({ ...p, checkoutStatus: status }), owner),
              )
              .catch(showIssue);
        } else
          edit((p) => ({
            ...p,
            checkoutStatus: subscription.payment,
            subscription:
              subscription.payment === "failed" ||
              subscription.payment === "pending"
                ? p.subscription
                : subscription,
          }));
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
export async function restoreProfile() {
  if (!usingApi) return;
  usePortal.setState({ restoring: true, issue: undefined });
  try {
    const p = await api<Profile>("/api/profile");
    usePortal.setState({ active: p.user.id, profiles: { [p.user.id]: p } });
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 401)) {
      showIssue(error);
      throw error;
    }
    usePortal.setState({ active: undefined, profiles: {} });
  } finally {
    usePortal.setState({ restoring: false });
  }
}
export function showIssue(error: unknown) {
  if (
    error instanceof ApiError &&
    error.status === 401 &&
    usePortal.getState().active
  ) {
    queues.clear();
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
type Queue = { owner: string; items: Change[]; running?: Promise<void> };
const queues = new Map<string, Queue>();
const submissions = new Map<string, Promise<void>>();
const retryAfter = new Map<string, number>();
async function flushAttempt(id: string) {
  const queue = queues.get(id);
  if (!queue) return;
  if (queue.running) return queue.running;
  queue.running = (async () => {
    while (queue.items.length && queues.get(id) === queue) {
      const next = await api<Attempt>(
        "/api/attempts/" + id,
        "PATCH",
        queue.items[0],
      );
      queue.items.shift();
      if (next.finished) queue.items.length = 0;
      if (!queue.items.length)
        edit(
          (p) => ({
            ...p,
            attempts: p.attempts.map((a) => (a.id === id ? next : a)),
          }),
          queue.owner,
        );
    }
    usePortal.setState({ issue: undefined });
  })().finally(() => {
    queue.running = undefined;
    if (!queue.items.length && queues.get(id) === queue) queues.delete(id);
  });
  return queue.running;
}
function queueChange(id: string, input: Change) {
  const owner = usePortal.getState().active;
  if (!owner) return;
  const queue = queues.get(id) ?? { owner, items: [] };
  queues.set(id, queue);
  queue.items.push(input);
  void flushAttempt(id).catch(showIssue);
}
export function retrySaves() {
  for (const id of queues.keys()) void flushAttempt(id).catch(showIssue);
}
export function move(id: string, n: number) {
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
    return state.updateAttempt(id, (a) => response(a, patch, Date.now(), questionId));
  const a = current(state)?.attempts.find((a) => a.id === id);
  if (!a || a.finished || !a.config.ids.includes(questionId) ||
      (typeof a.deadline === "number" && a.deadline <= apiNow())) return;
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
    ? flushAttempt(id).then(() =>
        automatic
          ? api<Attempt>("/api/attempts/" + id)
          : api<Attempt>("/api/attempts/" + id + "/submit", "POST"),
      )
    : loadKeys(a.config.ids).then((questions) => finish(a, questions, now));
  const task = completion
    .then((completed) =>
      edit(
        (p) => ({
          ...p,
          attempts: p.attempts.map((a) => (a.id === id ? completed : a)),
        }),
        p.user.id,
      ),
    )
    .finally(() => submissions.delete(id));
  submissions.set(id, task);
  return task;
}
