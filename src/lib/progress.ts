"use client";
import { useSyncExternalStore } from "react";

/**
 * Learning progress lives in this browser's localStorage and nowhere else.
 * There is no account, no server call and no identifier.
 */
export interface Progress {
  done: Record<string, number>;
  quiz: Record<string, { right: number; total: number }>;
  challenges: Record<string, number>;
  labs: Record<string, number>;
  /** The step a reader last had open in a lesson. Added later, so older saved progress has none. */
  steps: Record<string, string>;
  last: string | null;
  days: string[];
}
const KEY = "keyspace-lab:v1";
const EMPTY: Progress = { done: {}, quiz: {}, challenges: {}, labs: {}, steps: {}, last: null, days: [] };
let state: Progress = EMPTY;
let loaded = false;
/** Saving works, so other tabs may have saved too: read again before each change. */
let stored = true;
const listeners = new Set<() => void>();

const record = <T,>(x: unknown, ok: (v: unknown) => boolean): Record<string, T> =>
  x && typeof x === "object" && !Array.isArray(x) ? (Object.fromEntries(Object.entries(x).filter(([, v]) => ok(v))) as Record<string, T>) : {};
const isNum = (v: unknown) => typeof v === "number" && Number.isFinite(v);
/** Keeps what is usable. Saved data can be damaged, or come from another version of the site. */
function clean(raw: unknown): Progress {
  if (!raw || typeof raw !== "object") return EMPTY;
  const r = raw as Record<string, unknown>;
  return {
    done: record(r.done, isNum),
    quiz: record(r.quiz, (v) => !!v && typeof v === "object" && isNum((v as { right?: unknown }).right) && isNum((v as { total?: unknown }).total)),
    challenges: record(r.challenges, isNum),
    labs: record(r.labs, isNum),
    steps: record(r.steps, (v) => typeof v === "string"),
    last: typeof r.last === "string" ? r.last : null,
    days: Array.isArray(r.days) ? r.days.filter((d) => typeof d === "string") : [],
  };
}
function read(): void {
  try {
    const raw = localStorage.getItem(KEY);
    state = raw ? clean(JSON.parse(raw)) : EMPTY;
  } catch (e) {
    // Blocked storage keeps the progress of this visit. Text that can't be read starts from nothing.
    if (e instanceof SyntaxError) state = EMPTY;
  }
}
function load(): void {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  read();
  // Another tab saved something.
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY && e.key !== null) return;
    read();
    listeners.forEach((l) => l());
  });
}
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function update(f: (p: Progress) => Progress): void {
  load();
  if (stored) read();
  const next = f(state);
  const d = today();
  state = next.days.includes(d) ? next : { ...next, days: [...next.days, d].slice(-400) };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    stored = true;
  } catch {
    stored = false;
  }
  listeners.forEach((l) => l());
}

export const finishLesson = (id: string) => update((p) => ({ ...p, done: { ...p.done, [id]: p.done[id] ?? Date.now() } }));
export const reopenLesson = (id: string) =>
  update((p) => {
    const done = { ...p.done };
    delete done[id];
    return { ...p, done };
  });
export const visitLesson = (id: string) => update((p) => (p.last === id ? p : { ...p, last: id }));
export const saveStep = (id: string, step: string) => update((p) => (p.steps[id] === step ? p : { ...p, steps: { ...p.steps, [id]: step } }));
export const saveQuiz = (id: string, right: number, total: number) => update((p) => ({ ...p, quiz: { ...p.quiz, [id]: { right, total } } }));
export const passChallenge = (id: string) => update((p) => (p.challenges[id] ? p : { ...p, challenges: { ...p.challenges, [id]: Date.now() } }));
export const markLab = (id: string) => update((p) => (p.labs[id] ? p : { ...p, labs: { ...p.labs, [id]: Date.now() } }));
export const clearProgress = () => {
  state = EMPTY;
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
  listeners.forEach((l) => l());
};

export function useProgress(): Progress {
  return useSyncExternalStore(
    (cb) => {
      load();
      listeners.add(cb);
      queueMicrotask(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => EMPTY,
  );
}

/** Consecutive days ending today or yesterday. */
export function streak(days: string[]): number {
  const set = new Set(days);
  const d = new Date();
  const key = () => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (!set.has(key())) d.setDate(d.getDate() - 1);
  let n = 0;
  while (set.has(key())) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
