/**
 * Many application servers reading cached keys in front of a database with a few connections.
 * The cache follows Redis semantics: a key exists until its expiry, SET NX succeeds only when
 * the key is absent. The database serves queries first come, first served on `dbSlots`
 * connections. Time is in milliseconds; arrivals are random but seeded. Costs are inputs.
 */
import { makeRng } from "@/engine/util";

export type Strategy = "none" | "lock" | "early" | "swr" | "jitter";
export interface StampedeParams {
  rate: number;
  keys: number;
  ttlS: number;
  dbMs: number;
  dbSlots: number;
  strategy: Strategy;
  /** Percentage of requests for ids that aren't in the database. */
  missingShare: number;
  missingIds: "few" | "random";
  negative: boolean;
  bloom: boolean;
  seed: number;
}
export const DEFAULT_STAMPEDE: StampedeParams = { rate: 1000, keys: 1, ttlS: 10, dbMs: 100, dbSlots: 10, strategy: "none", missingShare: 0, missingIds: "few", negative: false, bloom: false, seed: 11 };
export const REDIS_MS = 0.5;
export const LOCK_MS = 1000;
export const POLL_MS = 50;
/** A waiting reader doubles its pause after each try, up to this. */
export const POLL_MAX_MS = 1000;
/** The application gives up on a read after this long. */
export const CLIENT_TIMEOUT_MS = 5000;
export const NEGATIVE_TTL_MS = 5000;
export const JITTER = 0.2;
export const BLOOM_FP = 0.01;
/** Width of a bar in the timeline. */
export const BUCKET_MS = 250;

export interface StampedeResult {
  requests: number;
  dbQueries: number;
  /** Queries for ids that don't exist. */
  dbMissing: number;
  peakPerSec: number;
  maxQueue: number;
  p50: number;
  p99: number;
  max: number;
  stale: number;
  waited: number;
  /** Reads that gave up after CLIENT_TIMEOUT_MS. */
  gaveUp: number;
  timeline: number[];
  durationMs: number;
}

interface Entry {
  expireAt: number;
  softAt: number;
  /** How long the last rebuild took, for early refresh. */
  delta: number;
  lockUntil: number;
  refreshing: boolean;
}
type EvBody = { k: "req"; key: number; start: number; tries: number } | { k: "fill"; key: number; took: number; started: number } | { k: "neg"; id: number };
type Ev = { t: number; seq: number } & EvBody;

class Heap {
  private a: Ev[] = [];
  push(e: Ev) {
    const a = this.a;
    a.push(e);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].t < e.t || (a[p].t === e.t && a[p].seq < e.seq)) break;
      a[i] = a[p];
      i = p;
    }
    a[i] = e;
  }
  pop(): Ev | undefined {
    const a = this.a;
    if (!a.length) return undefined;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      const less = (x: Ev, y: Ev) => x.t < y.t || (x.t === y.t && x.seq < y.seq);
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && less(a[l], a[m])) m = l;
        if (r < a.length && less(a[r], a[m])) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
  get size() {
    return this.a.length;
  }
}

export const durationOf = (p: StampedeParams) => p.ttlS * 2500;

export function runStampede(p: StampedeParams): StampedeResult {
  const rng = makeRng(p.seed);
  const end = durationOf(p);
  const ttl = () => p.ttlS * 1000 * (p.strategy === "jitter" ? 1 + JITTER * (2 * rng() - 1) : 1);
  const heap = new Heap();
  let seq = 0;
  const push = (e: { t: number } & EvBody) => heap.push({ ...e, seq: seq++ });
  // Warm cache: every key was stored at time 0, as after a deploy that preloads it.
  const cache: (Entry | null)[] = Array.from({ length: p.keys }, () => {
    const life = ttl();
    return { expireAt: p.strategy === "swr" ? 2 * life : life, softAt: life, delta: p.dbMs, lockUntil: 0, refreshing: false };
  });
  const negative = new Map<number, number>();
  const slots = new Array<number>(p.dbSlots).fill(0);
  const started: number[] = [];
  const finishes: number[] = [];
  let dbMissing = 0;
  /** Sends one query; returns when its answer is back. */
  const query = (t: number) => {
    let i = 0;
    for (let j = 1; j < slots.length; j++) if (slots[j] < slots[i]) i = j;
    const begin = Math.max(t, slots[i]);
    slots[i] = begin + p.dbMs;
    started.push(t);
    finishes.push(slots[i]);
    return slots[i];
  };
  let t = 0;
  for (;;) {
    t += (-Math.log(1 - rng()) * 1000) / p.rate;
    if (t > end) break;
    push({ t, k: "req", key: Math.floor(rng() * p.keys), start: t, tries: 0 });
  }
  const latencies: number[] = [];
  let gaveUp = 0;
  /** A read ends: answered, or abandoned at the timeout while its query may still run. */
  const finish = (ms: number) => {
    if (ms > CLIENT_TIMEOUT_MS) gaveUp++;
    latencies.push(Math.min(ms, CLIENT_TIMEOUT_MS));
  };
  let stale = 0;
  const rebuild = (now: number, key: number, start: number) => {
    const done = query(now);
    push({ t: done, k: "fill", key, took: done - now, started: start });
    return done;
  };
  for (let e = heap.pop(); e; e = heap.pop()) {
    if (e.k === "fill") {
      const life = ttl();
      cache[e.key] = { expireAt: e.t + (p.strategy === "swr" ? 2 * life : life), softAt: e.t + life, delta: e.took, lockUntil: 0, refreshing: false };
      continue;
    }
    if (e.k === "neg") {
      negative.set(e.id, e.t + NEGATIVE_TTL_MS);
      continue;
    }
    const now = e.t;
    // Some requests ask for an id that isn't in the database at all.
    if (e.start === now && p.missingShare > 0 && rng() * 100 < p.missingShare) {
      const id = p.missingIds === "few" ? Math.floor(rng() * 20) : Math.floor(rng() * 1e9);
      if (p.bloom && rng() >= BLOOM_FP) {
        finish(REDIS_MS);
        continue;
      }
      if (p.negative && (negative.get(id) ?? 0) > now) {
        finish(REDIS_MS);
        continue;
      }
      const done = query(now);
      dbMissing++;
      if (p.negative) push({ t: done, k: "neg", id });
      finish(done - now + REDIS_MS);
      continue;
    }
    const c = cache[e.key];
    const present = c !== null && now < c.expireAt;
    if (present && c) {
      if (p.strategy === "swr" && now >= c.softAt) {
        stale++;
        if (!c.refreshing) {
          c.refreshing = true;
          rebuild(now, e.key, now);
        }
      } else if (p.strategy === "early" && now - c.delta * Math.log(1 - rng()) >= c.expireAt) {
        // XFetch: the closer to expiry, the likelier this reader rebuilds it now, while others still hit.
        const done = rebuild(now, e.key, e.start);
        finish(done - e.start + REDIS_MS);
        continue;
      }
      finish(now - e.start + REDIS_MS);
      continue;
    }
    if (p.strategy === "lock") {
      const entry = c ?? { expireAt: 0, softAt: 0, delta: p.dbMs, lockUntil: 0, refreshing: false };
      cache[e.key] = entry;
      if (entry.lockUntil <= now) {
        // SET lock NX PX 1000 succeeded: this reader rebuilds, the rest wait and read again.
        entry.lockUntil = now + LOCK_MS;
        const done = rebuild(now, e.key, e.start);
        finish(done - e.start + REDIS_MS);
      } else if (now - e.start >= CLIENT_TIMEOUT_MS) finish(now - e.start + 1);
      else push({ t: now + Math.min(POLL_MAX_MS, POLL_MS * 2 ** e.tries), k: "req", key: e.key, start: e.start, tries: e.tries + 1 });
      continue;
    }
    const done = rebuild(now, e.key, e.start);
    finish(done - e.start + REDIS_MS);
  }
  const timeline = new Array<number>(Math.ceil(end / BUCKET_MS)).fill(0);
  for (const s of started) if (s < end) timeline[Math.floor(s / BUCKET_MS)]++;
  let peakPerSec = 0;
  const per = 1000 / BUCKET_MS;
  for (let i = 0; i + per <= timeline.length; i++) peakPerSec = Math.max(peakPerSec, timeline.slice(i, i + per).reduce((a, b) => a + b, 0));
  // The longest line of queries waiting for a connection at once.
  const marks = started.map((s, i) => [s, finishes[i] - p.dbMs] as const);
  const evs: [number, number][] = [];
  for (const [s, b] of marks) if (b > s) evs.push([s, 1], [b, -1]);
  evs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let q = 0;
  let maxQueue = 0;
  for (const [, d] of evs) maxQueue = Math.max(maxQueue, (q += d));
  const sorted = [...latencies].sort((a, b) => a - b);
  const at = (x: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(x * sorted.length) - 1))] ?? 0;
  return {
    requests: latencies.length,
    dbQueries: started.length,
    dbMissing,
    peakPerSec,
    maxQueue,
    p50: at(0.5),
    p99: at(0.99),
    max: sorted[sorted.length - 1] ?? 0,
    stale,
    waited: latencies.filter((l) => l > 10).length,
    gaveUp,
    timeline,
    durationMs: end,
  };
}
