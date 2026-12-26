import { makeRng } from "@/engine/util";

export type ArchMode = "pg" | "cache" | "primary";
/** Something that happens halfway through the traffic. */
export type ArchEvent = "none" | "redis-restart" | "redis-down" | "pg-down";
export interface ArchParams {
  requests: number;
  readPct: number;
  keys: number;
  /** 0 = every key equally likely, 1 = strongly skewed towards a few keys. */
  skew: number;
  /** Assumed service times in milliseconds, set by the learner. */
  redisMs: number;
  pgReadMs: number;
  pgWriteMs: number;
  /** Requests a cached entry lives for. */
  ttl: number;
  event?: ArchEvent;
  /** Share of writes that another program sends straight to PostgreSQL, so nobody clears the cache. */
  outsidePct?: number;
  /** Requests whose writes had not reached a file yet when Redis stopped. */
  unsaved?: number;
}
export interface ArchStep {
  id: number;
  op: "read" | "write";
  key: string;
  path: string[];
  ms: number;
  hit: boolean | null;
  outcome: "ok" | "stale" | "failed" | "lost";
}
export interface ArchResult {
  steps: ArchStep[];
  avgMs: number;
  p99Ms: number;
  worstMs: number;
  pgQueries: number;
  redisOps: number;
  hitRate: number | null;
  stale: number;
  failed: number;
  lost: number;
  /** PostgreSQL queries per group of WINDOW requests. */
  pgLoad: number[];
}
export const WINDOW = 10;

/** Same request stream for every mode, so the three designs can be compared fairly. */
export function runArch(mode: ArchMode, p: ArchParams, seed = 11): ArchResult {
  const rng = makeRng(seed);
  const event = p.event ?? "none";
  const middle = Math.floor(p.requests / 2);
  const cache = new Map<string, { until: number; version: number }>();
  const truth = new Map<string, number>();
  const steps: ArchStep[] = [];
  const pgLoad: number[] = Array.from({ length: Math.ceil(p.requests / WINDOW) }, () => 0);
  let pg = 0;
  let redis = 0;
  let hits = 0;
  let reads = 0;
  for (let i = 0; i < p.requests; i++) {
    const op = rng() * 100 < p.readPct ? "read" : "write";
    const k = Math.min(p.keys - 1, Math.floor(p.keys * rng() ** (1 + p.skew * 4)));
    const outside = rng() * 100 < (p.outsidePct ?? 0);
    const key = `product:${k}`;
    const path: string[] = [];
    const after = i >= middle;
    if (i === middle && event === "redis-restart") {
      cache.clear();
      if (mode === "primary") for (const s of steps) if (s.op === "write" && s.id > middle - (p.unsaved ?? 0)) s.outcome = "lost";
    }
    const redisUp = !(after && event === "redis-down");
    const pgUp = !(after && event === "pg-down");
    let ms = 0;
    let hit: boolean | null = null;
    let outcome: ArchStep["outcome"] = "ok";
    const toRedis = (cmd: string) => {
      redis += 1;
      ms += p.redisMs;
      path.push(cmd);
    };
    const toPg = (cmd: string, cost: number) => {
      if (!pgUp) {
        path.push(`${cmd} fails`);
        outcome = "failed";
        return false;
      }
      pg += 1;
      pgLoad[Math.floor(i / WINDOW)] += 1;
      ms += cost;
      path.push(cmd);
      return true;
    };
    if (mode === "pg") toPg(op === "read" ? "SELECT" : "UPDATE", op === "read" ? p.pgReadMs : p.pgWriteMs);
    else if (mode === "primary") {
      if (redisUp) toRedis(op === "read" ? "GET" : "SET");
      else {
        path.push(op === "read" ? "GET fails" : "SET fails");
        outcome = "failed";
      }
    } else if (op === "read") {
      reads++;
      const entry = redisUp ? cache.get(key) : undefined;
      if (redisUp) toRedis("GET");
      hit = !!entry && entry.until > i;
      if (hit && entry) {
        hits++;
        if (entry.version !== (truth.get(key) ?? 0)) outcome = "stale";
      } else if (toPg("SELECT", p.pgReadMs) && redisUp) {
        toRedis("SET EX");
        cache.set(key, { until: i + p.ttl, version: truth.get(key) ?? 0 });
      }
    } else if (toPg("UPDATE", p.pgWriteMs)) {
      truth.set(key, (truth.get(key) ?? 0) + 1);
      if (redisUp && !outside) {
        toRedis("DEL");
        cache.delete(key);
      }
    }
    steps.push({ id: i + 1, op, key, path, ms, hit, outcome });
  }
  const served = steps.filter((s) => s.outcome !== "failed").map((s) => s.ms).sort((a, b) => a - b);
  const count = (o: ArchStep["outcome"]) => steps.filter((s) => s.outcome === o).length;
  return {
    steps,
    avgMs: served.reduce((n, x) => n + x, 0) / Math.max(1, served.length),
    p99Ms: served[Math.max(0, Math.ceil(served.length * 0.99) - 1)] ?? 0,
    worstMs: served[served.length - 1] ?? 0,
    pgQueries: pg,
    redisOps: redis,
    hitRate: mode === "cache" ? (reads ? hits / reads : 0) : null,
    stale: count("stale"),
    failed: count("failed"),
    lost: count("lost"),
    pgLoad,
  };
}

/* ------------------------------------------------- one request, hop by hop */

export type Place = "app" | "redis" | "pg";
export interface Leg {
  from: Place;
  to: Place;
  text: string;
  payload: string;
}
export interface FlowState {
  mode: ArchMode;
  /** The price in each store, or null where it isn't stored. */
  pg: number | null;
  redis: number | null;
  request: string;
  legs: Leg[];
  at: number;
  answer: string;
  trips: number;
  /** What each store had before this request. */
  was: { pg: number | null; redis: number | null };
}
/** What a store has at the current step. A change counts from the step on that brings it. */
export function priceAt(s: FlowState, p: "pg" | "redis"): number | null {
  const change = s.legs.findIndex((l) => l.to === p && /^(SET|DEL|UPDATE)/.test(l.payload));
  return change > s.at ? s.was[p] : s[p];
}
export type FlowAction = { type: "mode"; mode: ArchMode } | { type: "read" } | { type: "write" } | { type: "expire" } | { type: "outside" } | { type: "next" };
export const flowStart = (mode: ArchMode): FlowState => ({ mode, pg: mode === "primary" ? null : 20, redis: mode === "primary" ? 20 : null, request: "", legs: [], at: -1, answer: "", trips: 0, was: { pg: null, redis: null } });
const leg = (from: Place, to: Place, payload: string, text: string): Leg => ({ from, to, payload, text });

export function flowReducer(s: FlowState, a: FlowAction): FlowState {
  if (a.type === "mode") return flowStart(a.mode);
  if (a.type === "next") return s.at < s.legs.length - 1 ? { ...s, at: s.at + 1 } : s;
  if (s.at < s.legs.length - 1) return s;
  if (a.type === "expire") return { ...s, redis: s.mode === "cache" ? null : s.redis, legs: [], at: -1, request: "Time passes", answer: "The copy in Redis reached the end of its time and is gone." };
  if (a.type === "outside") return s.pg === null ? s : { ...s, pg: s.pg + 1, legs: [], at: -1, request: "nothing to do", answer: `It changed the price to ${s.pg + 1} in PostgreSQL and did not touch Redis.${s.redis !== null ? " The copy in Redis is now wrong." : ""}` };
  const legs: Leg[] = [];
  let { pg, redis } = s;
  let answer: string;
  if (a.type === "read") {
    if (s.mode === "pg") {
      legs.push(leg("app", "pg", "SELECT price ... WHERE id = 7", "Your program asks the database."), leg("pg", "app", `${pg}`, "The database finds the price and sends it back."));
      answer = `The page shows ${pg}. One trip.`;
    } else if (redis !== null) {
      legs.push(leg("app", "redis", "GET product:7", "Your program asks Redis."), leg("redis", "app", `"${redis}"`, s.mode === "cache" ? "This is a hit: Redis has a copy. The database has no work." : "Redis answers from memory."));
      answer = `The page shows ${redis}. One trip.${pg !== null && pg !== redis ? ` This price is old. In PostgreSQL it is ${pg}.` : ""}`;
    } else {
      legs.push(
        leg("app", "redis", "GET product:7", "Your program asks Redis first."),
        leg("redis", "app", "(nil)", "This is a miss: Redis has no copy. (nil) means \"nothing\"."),
        leg("app", "pg", "SELECT price ... WHERE id = 7", "So your program asks the database."),
        leg("pg", "app", `${pg}`, "The database sends the price."),
        leg("app", "redis", `SET product:7 ${pg} EX 60`, "Your program saves a copy in Redis for 60 seconds."),
        leg("redis", "app", "OK", "The next read will be a hit."),
      );
      redis = pg;
      answer = `The page shows ${pg}. Three trips. A miss is slower than having no cache at all.`;
    }
  } else {
    const price = (s.mode === "primary" ? (redis ?? 0) : (pg ?? 0)) + 1;
    if (s.mode === "primary") {
      legs.push(leg("app", "redis", `SET product:7 ${price}`, "Your program saves the new price in Redis."), leg("redis", "app", "OK", "The price is in memory. When it gets to the disk depends on your settings."));
      redis = price;
      answer = `The price is ${price}. One trip, and the only copy is in Redis.`;
    } else {
      legs.push(leg("app", "pg", `UPDATE ... SET price = ${price} WHERE id = 7`, "First the database, because it has the real data."), leg("pg", "app", "UPDATE 1", "The new price is saved on disk."));
      pg = price;
      if (s.mode === "cache") {
        legs.push(leg("app", "redis", "DEL product:7", "Then your program deletes the old copy in Redis."), leg("redis", "app", redis === null ? "(integer) 0" : "(integer) 1", redis === null ? "There was no copy to delete." : "The copy is gone. The next read fetches the new price."));
        redis = null;
      }
      answer = `The price is ${price}. ${s.mode === "cache" ? "Two trips." : "One trip."}`;
    }
  }
  return { ...s, pg, redis, legs, at: 0, request: a.type === "read" ? "A read" : "A write", answer, trips: legs.length / 2, was: { pg: s.pg, redis: s.redis } };
}
