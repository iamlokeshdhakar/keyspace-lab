import { plural } from "@/lib/words";
/** One "recent visits" list that two application servers keep up to date, in three designs. */
export type Design = "opaque" | "checked" | "list";
export type Who = "A" | "B";
export interface Editor {
  /** What this server read, or null when it has nothing in hand. */
  copy: number[] | null;
  /** The version it read, for the checked design. */
  token: number;
}
export interface VisitsState {
  design: Design;
  /** Visits kept, newest first. */
  keep: number;
  stored: number[];
  version: number;
  next: number;
  who: Record<Who, Editor>;
  trips: number;
  /** Payload bytes in both directions, without protocol overhead. */
  bytes: number;
  recorded: number;
  /** Visits that got an OK and are missing now. A server with an old copy can also bring one back. */
  missing: number[];
  retries: number;
  log: { text: string; kind: "info" | "good" | "bad" }[];
}
export type VisitsAction = { type: "step"; who: Who } | { type: "crowd"; seed: number } | { type: "design"; design: Design } | { type: "keep"; keep: number } | { type: "reset" };

/** One stored page view: a time, a path and a visitor. */
export const VISIT_BYTES = 40;
const idle = (): Record<Who, Editor> => ({ A: { copy: null, token: 0 }, B: { copy: null, token: 0 } });
export function initVisits(design: Design = "opaque", keep = 5): VisitsState {
  return { design, keep, stored: [], version: 0, next: 1, who: idle(), trips: 0, bytes: 0, recorded: 0, missing: [], retries: 0, log: [] };
}

/** What the next press of a server's button does. */
export const nextMove = (s: VisitsState, w: Who): string => (s.design === "list" ? "send LPUSH and LTRIM" : s.who[w].copy ? "write it back" : "read the list");

function step(s: VisitsState, w: Who): VisitsState {
  const me = s.who[w];
  if (s.design === "list") {
    // Both commands travel together. Each is atomic, and trimming twice does no harm, so order doesn't matter.
    const v = s.next;
    return {
      ...s,
      stored: [v, ...s.stored].slice(0, s.keep),
      next: v + 1,
      trips: s.trips + 1,
      bytes: s.bytes + VISIT_BYTES,
      recorded: s.recorded + 1,
      log: [...s.log, { text: `${w} sent visit ${v}. Redis added it to the list and cut off the end.`, kind: "good" }],
    };
  }
  if (!me.copy)
    return {
      ...s,
      who: { ...s.who, [w]: { copy: s.stored, token: s.version } },
      trips: s.trips + 1,
      bytes: s.bytes + s.stored.length * VISIT_BYTES,
      log: [...s.log, { text: `${w} read the list (${plural(s.stored.length, "visit")}).`, kind: "info" }],
    };
  const done = { ...s.who, [w]: { copy: null, token: 0 } };
  const v = s.next;
  const whole = [v, ...me.copy];
  const value = whole.slice(0, s.keep);
  const sent = { trips: s.trips + 1, bytes: s.bytes + value.length * VISIT_BYTES };
  if (s.design === "checked" && me.token !== s.version)
    return { ...s, ...sent, who: done, retries: s.retries + 1, log: [...s.log, { text: `${w} was refused, because the list has changed since ${w} read it. ${w} has to start again.`, kind: "bad" }] };
  // Anything stored now that this copy never contained disappears with the overwrite.
  const gone = s.stored.filter((x) => !whole.includes(x) && (whole.length <= s.keep || x > value[value.length - 1]));
  return {
    ...s,
    ...sent,
    who: done,
    stored: value,
    version: s.version + 1,
    next: v + 1,
    recorded: s.recorded + 1,
    missing: [...s.missing, ...gone].filter((x) => !value.includes(x)),
    log: [...s.log, gone.length ? { text: `${w} saved visit ${v}, but its copy was old. Lost: visit ${gone.join(", ")}.`, kind: "bad" } : { text: `${w} saved the list with visit ${v} at the front.`, kind: "good" }],
  };
}

export function visitsReducer(s: VisitsState, a: VisitsAction): VisitsState {
  if (a.type === "reset") return initVisits(s.design, s.keep);
  if (a.type === "design") return initVisits(a.design, s.keep);
  if (a.type === "keep") return initVisits(s.design, a.keep);
  if (a.type === "step") return step(s, a.who);
  // Both servers work at once: who goes next is a coin toss, the same one for every design.
  let t = s;
  let x = a.seed >>> 0 || 1;
  const goal = s.recorded + 100;
  while (t.recorded < goal) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    t = step(t, x >>> 31 ? "A" : "B");
  }
  return { ...t, log: [...s.log, { text: `100 more visits arrived at both servers at once. ${t.missing.length - s.missing.length} were lost, and ${t.retries - s.retries} times a server was refused and had to start again.`, kind: t.missing.length > s.missing.length ? "bad" : "good" }] };
}
