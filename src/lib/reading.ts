"use client";
import { useSyncExternalStore } from "react";

/** One step at a time, or everything on one page. All labs of the family use this key. The choice holds for the next lesson too. */
const KEY = "lab-reading";
type Reading = "steps" | "page";
let now: Reading | null = null;
const listeners = new Set<() => void>();
function read(): Reading {
  if (now === null)
    try {
      now = localStorage.getItem(KEY) === "page" ? "page" : "steps";
    } catch {
      now = "steps";
    }
  return now;
}
export function setReading(r: Reading): void {
  now = r;
  try {
    localStorage.setItem(KEY, r);
  } catch {
    // Storage is blocked: the choice holds for this visit.
  }
  listeners.forEach((l) => l());
}
export const useReading = (): Reading =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    read,
    () => "steps",
  );
