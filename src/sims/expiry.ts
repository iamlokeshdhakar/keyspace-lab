/** Lazy and active expiry over a field of keys, after expireIfNeeded (db.c) and activeExpireCycle (expire.c). */
import { makeRng } from "@/engine/util";

export const CYCLE_MS = 100;
export const BATCH = 20;
/** The cycle repeats while more than this share of a batch had expired. */
export const STALE_PCT = 10;

export interface ExpKey {
  id: number;
  expireAt: number;
  gone: "lazy" | "active" | null;
}
export type TtlMode = "spread" | "same" | "jitter";
export interface ExpState {
  now: number;
  keys: ExpKey[];
  active: boolean;
  mode: TtlMode;
  cursor: number;
  cycles: { at: number; batches: number[] }[];
  log: { at: number; text: string; kind: "info" | "good" | "bad" }[];
}

/** "jitter" adds a random 0 to `jitterPct` percent to the base, so no key lives shorter than planned. */
export function ttls(mode: TtlMode, n: number, baseMs: number, jitterPct: number, seed = 5): number[] {
  const rng = makeRng(seed);
  return Array.from({ length: n }, () => {
    const r = rng();
    if (mode === "same") return baseMs;
    if (mode === "spread") return Math.round((0.1 + 1.9 * r) * baseMs);
    return Math.round(baseMs * (1 + (jitterPct * r) / 100));
  });
}
export function initExpiry(mode: TtlMode = "spread", active = true, n = 120): ExpState {
  return {
    now: 0,
    keys: ttls(mode, n, 10_000, 40).map((expireAt, id) => ({ id: id + 1, expireAt, gone: null })),
    active,
    mode,
    cursor: 0,
    cycles: [],
    log: [{ at: 0, text: `${n} keys were saved. Background cleaning is ${active ? "on" : "off"}.`, kind: "info" }],
  };
}
export type ExpAction = { type: "tick"; cycles?: number } | { type: "read"; id: number } | { type: "active"; on: boolean } | { type: "reset"; mode: TtlMode };

export function expiryReducer(s: ExpState, a: ExpAction): ExpState {
  switch (a.type) {
    case "reset":
      return initExpiry(a.mode, s.active, s.keys.length);
    case "active":
      return { ...s, active: a.on, log: [...s.log, { at: s.now, text: `Background cleaning is now ${a.on ? "on" : "off"}.`, kind: "info" as const }].slice(-50) };
    case "read": {
      const k = s.keys.find((x) => x.id === a.id);
      if (!k) return s;
      const dead = !k.gone && k.expireAt <= s.now;
      const text = k.gone ? `GET k${k.id}: (nil). The key was deleted before.` : dead ? `GET k${k.id}: (nil). The key had expired, so this read deleted it.` : `GET k${k.id}: found. It has ${((k.expireAt - s.now) / 1000).toFixed(1)} s left.`;
      return { ...s, keys: dead ? s.keys.map((x) => (x === k ? { ...x, gone: "lazy" as const } : x)) : s.keys, log: [...s.log, { at: s.now, text, kind: dead ? ("good" as const) : ("info" as const) }].slice(-50) };
    }
    case "tick": {
      let st = s;
      for (let c = 0; c < (a.cycles ?? 1); c++) st = cycle({ ...st, now: st.now + CYCLE_MS });
      return st;
    }
  }
}
function cycle(s: ExpState): ExpState {
  if (!s.active) return s;
  const keys = s.keys.slice();
  let cursor = s.cursor;
  const batches: number[] = [];
  while (true) {
    const live = keys.flatMap((k, i) => (k.gone ? [] : [i]));
    if (!live.length) break;
    const start = live.findIndex((i) => i >= cursor);
    const order = start < 0 ? live : [...live.slice(start), ...live.slice(0, start)];
    const pick = order.slice(0, BATCH);
    let dead = 0;
    for (const i of pick) {
      if (keys[i].expireAt > s.now) continue;
      dead++;
      keys[i] = { ...keys[i], gone: "active" };
    }
    cursor = (pick[pick.length - 1] + 1) % keys.length;
    batches.push(dead);
    if ((dead * 100) / pick.length <= STALE_PCT || batches.length > 50) break;
  }
  const total = batches.reduce((n, b) => n + b, 0);
  return {
    ...s,
    keys,
    cursor,
    cycles: [...s.cycles, { at: s.now, batches }].slice(-400),
    log: total >= 5 ? [...s.log, { at: s.now, text: `One cleaning deleted ${total} keys in ${batches.length} round${batches.length === 1 ? "" : "s"}. Expired keys in each round: ${batches.join(", ")}.`, kind: "good" as const }].slice(-50) : s.log,
  };
}
/** How many of `n` entries pass their TTL in each second. */
export function expiriesPerSecond(n: number, baseMs: number, jitterPct: number): number[] {
  const t = ttls("jitter", n, baseMs, jitterPct);
  const out = Array.from({ length: Math.ceil((baseMs * 1.6) / 1000) }, () => 0);
  for (const x of t) out[Math.min(out.length - 1, Math.floor(x / 1000))]++;
  return out;
}

/**
 * When does the message "expired" come? The cleaning looks at about 20 keys with a TTL in each round and runs
 * ten times a second. While few of them have expired it stops after one round, so it passes 200 keys a second.
 * A command that touches the key also makes Redis delete it and send the message.
 */
export function messageDelay(others: number, readAfterS: number | null): { average: number; worst: number } {
  const worst = Math.max(0.1, (others + 1) / ((BATCH * 1000) / CYCLE_MS));
  const cap = (s: number) => (readAfterS === null ? s : Math.min(s, readAfterS));
  return { average: cap(worst / 2), worst: cap(worst) };
}
