/**
 * How many people watch a lesson right now? Two ways, side by side: a counter with INCR and DECR, and a sorted set with the
 * time at which each player was last heard. A player says "I'm here" every 30 seconds. Somebody counts for 60 seconds.
 */
export const BEAT = 30;
export const WINDOW = 60;
export interface Viewer {
  name: string;
  state: "watching" | "left" | "gone";
  /** When the sorted set heard from this player the last time. */
  seen: number;
}
export interface WatchState {
  now: number;
  viewers: Viewer[];
  counter: number;
  /** Members in the sorted set, with the last time as score. */
  zset: [string, number][];
  sweeper: boolean;
  log: { at: number; text: string; kind: "info" | "good" | "bad" }[];
}
export type WatchAction = { type: "join" } | { type: "leave" } | { type: "crash" } | { type: "wait" } | { type: "again" } | { type: "sweeper" } | { type: "reset" };
export const NAMES = ["ana", "bo", "chen", "dina", "emre", "fay", "gus", "hana"];

export const initWatch = (): WatchState => ({ now: 1000, viewers: [], counter: 0, zset: [], sweeper: true, log: [{ at: 1000, text: "Nobody watches lesson 7 yet.", kind: "info" }] });
const put = (z: [string, number][], name: string, at: number): [string, number][] => [...z.filter((x) => x[0] !== name), [name, at] as [string, number]].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
export const truth = (s: WatchState) => s.viewers.filter((v) => v.state === "watching").length;
/** ZCOUNT watching:7 (now - 60) +inf */
export const zcount = (s: WatchState) => s.zset.filter((x) => x[1] > s.now - WINDOW).length;

export function watchReducer(s: WatchState, a: WatchAction): WatchState {
  const say = (x: WatchState, text: string, kind: "info" | "good" | "bad" = "info"): WatchState => ({ ...x, log: [...x.log, { at: x.now, text, kind }].slice(-30) });
  const last = [...s.viewers].reverse().find((v) => v.state === "watching");
  switch (a.type) {
    case "reset":
      return initWatch();
    case "join": {
      const name = NAMES[s.viewers.length];
      if (!name) return s;
      return say({ ...s, viewers: [...s.viewers, { name, state: "watching", seen: s.now }], counter: s.counter + 1, zset: put(s.zset, name, s.now) }, `${name} opens the lesson: INCR viewers:7, and ZADD watching:7 ${s.now} ${name}.`, "good");
    }
    case "leave": {
      if (!last) return s;
      return say({ ...s, viewers: s.viewers.map((v) => (v === last ? { ...v, state: "left" } : v)), counter: s.counter - 1, zset: s.zset.filter((x) => x[0] !== last.name) }, `${last.name} closes the page. The page can still send DECR viewers:7 and ZREM watching:7 ${last.name}.`);
    }
    case "crash": {
      if (!last) return s;
      return say({ ...s, viewers: s.viewers.map((v) => (v === last ? { ...v, state: "gone" } : v)) }, `The laptop of ${last.name} has no battery any more. Nobody sends anything.`, "bad");
    }
    case "again": {
      if (!last) return s;
      return say({ ...s, counter: s.counter + 1, zset: put(s.zset, last.name, s.now) }, `The network was slow, so ${last.name} sends the first message twice: one more INCR, and the same ZADD again.`, "bad");
    }
    case "sweeper":
      return say({ ...s, sweeper: !s.sweeper }, s.sweeper ? "The job that cleans up doesn't run any more." : "The job that cleans up runs again.", s.sweeper ? "bad" : "good");
    case "wait": {
      const now = s.now + BEAT;
      let zset = s.zset;
      const here = s.viewers.filter((v) => v.state === "watching");
      for (const v of here) zset = put(zset, v.name, now);
      let n: WatchState = { ...s, now, zset, viewers: s.viewers.map((v) => (v.state === "watching" ? { ...v, seen: now } : v)) };
      n = say(n, here.length ? `30 seconds later: ZADD watching:7 ${now} for ${here.map((v) => v.name).join(", ")}.` : "30 seconds later. Nobody sends anything.");
      if (s.sweeper) {
        const old = n.zset.filter((x) => x[1] <= now - WINDOW);
        if (old.length) n = say({ ...n, zset: n.zset.filter((x) => x[1] > now - WINDOW) }, `ZREMRANGEBYSCORE watching:7 -inf ${now - WINDOW} removes ${old.map((x) => x[0]).join(", ")}.`, "good");
      }
      return n;
    }
  }
}
