import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  createAttempt,
  finish,
  response,
  transition,
} from "../features/assessment/engine";
import { loadKeys } from "../services/catalogue";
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
  setTheme: (theme: Portal["theme"]) => void;
  login: (user: User) => void;
  logout: () => void;
  start: (config: Configuration) => string;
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
      logout: () => set({ active: undefined }),
      start: (config) => {
        const id = crypto.randomUUID();
        const attempt = createAttempt(config, id, Date.now());
        edit((p) => ({ ...p, attempts: [attempt, ...p.attempts] }));
        return id;
      },
      updateAttempt: (id, transform) =>
        edit((p) => ({
          ...p,
          attempts: p.attempts.map((a) => (a.id === id ? transform(a) : a)),
        })),
      bookmark: (id) =>
        edit((p) => ({
          ...p,
          bookmarks: p.bookmarks.includes(id)
            ? p.bookmarks.filter((x) => x !== id)
            : [...p.bookmarks, id],
        })),
      subscription: (subscription) => edit((p) => ({ ...p, subscription })),
      checkout: (subscription) => edit((p) => ({
        ...p,
        checkoutStatus: subscription.payment,
        subscription: subscription.payment === "failed" || subscription.payment === "pending" ? p.subscription : subscription,
      })),
    }),
    {
      name: "rankbit-local-v1",
      partialize: ({ active, profiles, theme }) => ({
        active,
        profiles,
        theme,
      }),
    },
  ),
);
function edit(fn: (p: Profile) => Profile) {
  usePortal.setState((s) =>
    s.active && s.profiles[s.active]
      ? { profiles: { ...s.profiles, [s.active]: fn(s.profiles[s.active]) } }
      : s,
  );
}
export function useProfile() {
  return usePortal((s) => (s.active ? s.profiles[s.active] : undefined));
}
export const move = (id: string, n: number) =>
  usePortal.getState().updateAttempt(id, (a) => transition(a, n, Date.now()));
const submissions = new Map<string, Promise<void>>();
const retryAfter = new Map<string, number>();
export function submitExpired(id: string, now: number) {
  if (submissions.has(id) || (retryAfter.get(id) ?? 0) > now) return;
  void submit(id).then(
    () => retryAfter.delete(id),
    () => retryAfter.set(id, Date.now() + 15_000),
  );
}
export const saveResponse = (
  id: string,
  patch: Parameters<typeof response>[1],
) => {
  if (!submissions.has(id))
    usePortal
      .getState()
      .updateAttempt(id, (a) => response(a, patch, Date.now()));
};
export function submit(id: string): Promise<void> {
  const existing = submissions.get(id);
  if (existing) return existing;
  const state = usePortal.getState();
  const owner = state.active;
  const attempt = owner
    ? state.profiles[owner]?.attempts.find((a) => a.id === id)
    : undefined;
  if (!owner || !attempt || attempt.finished !== undefined)
    return Promise.resolve();
  const now = Date.now();
  const task = loadKeys(attempt.config.ids)
    .then((questions) => {
      const completed = finish(attempt, questions, now);
      usePortal.setState((state) => {
        const profile = state.profiles[owner];
        if (!profile) return state;
        return {
          profiles: {
            ...state.profiles,
            [owner]: {
              ...profile,
              attempts: profile.attempts.map((item) =>
                item.id === id && item.finished === undefined
                  ? completed
                  : item,
              ),
            },
          },
        };
      });
    })
    .finally(() => submissions.delete(id));
  submissions.set(id, task);
  return task;
}
