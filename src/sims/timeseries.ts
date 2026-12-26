/**
 * A time series as RedisTimeSeries stores it in compressed chunks (src/gorilla.c in the module):
 * - a timestamp costs 1 bit when the delta of deltas is 0, else a prefix and 5, 8, 11, 15, 32 or 64 bits;
 * - a value costs 1 bit when it equals the previous one, else 2 bits plus either the XOR block in the
 *   previous leading/trailing window or 5 + 6 bits to describe a new window (leading zeros capped at 31).
 * A sample that doesn't fit starts a new chunk. Retention drops whole chunks whose last timestamp is older
 * than last - retention (SeriesTrim); a compaction rule writes one sample per bucket when a later bucket starts.
 */
import { makeRng } from "@/engine/util";

export interface TsBits { dd: number; tsBits: number; xor: bigint; valBits: number }
export interface Chunk { start: number; samples: [number, number][]; bits: number; prevTs: number; prevDelta: number; prevVal: number; lead: number; trail: number }
export type Agg = "avg" | "min" | "max" | "sum" | "count" | "last";
export type Dup = "block" | "first" | "last" | "min" | "max" | "sum";
export interface Series {
  chunkBytes: number;
  retention: number;
  duplicate: Dup;
  chunks: Chunk[];
  total: number;
  dropped: number;
  last: [number, number] | null;
  rule: { agg: Agg; bucket: number; open: { start: number; values: number[] } | null } | null;
  dest: [number, number][];
}

const RANGES: [number, number][] = [[5, 2], [8, 3], [11, 4], [15, 5], [32, 6]];
/** appendInteger: bits for one timestamp, given the delta of deltas. */
export function tsBitsFor(dd: number): number {
  if (dd === 0) return 1;
  for (const [n, prefix] of RANGES) if (dd >= -(2 ** (n - 1)) && dd <= 2 ** (n - 1) - 1) return prefix + n;
  return 6 + 64;
}
const f64 = (v: number) => { const d = new DataView(new ArrayBuffer(8)); d.setFloat64(0, v); return d.getBigUint64(0); };
const clz = (x: bigint) => 64 - x.toString(2).length;
const ctz = (x: bigint) => {
  let n = 0;
  for (; !(x & 1n); n++) x >>= 1n;
  return n;
};
/** appendFloat: bits for one value and the new window. */
export function valBitsFor(v: number, prev: number, lead: number, trail: number): { xor: bigint; bits: number; lead: number; trail: number } {
  const xor = f64(v) ^ f64(prev);
  if (xor === 0n) return { xor, bits: 1, lead, trail };
  const l = Math.min(31, clz(xor));
  const t = ctz(xor);
  const block = 64 - l - t;
  const prevBlock = 64 - lead - trail;
  if (l >= lead && t >= trail && 5 + 6 + block > prevBlock) return { xor, bits: 2 + prevBlock, lead, trail };
  return { xor, bits: 2 + 5 + 6 + block, lead: l, trail: t };
}

export const newSeries = (chunkBytes = 4096, retention = 0, duplicate: Dup = "block"): Series => ({ chunkBytes, retention, duplicate, chunks: [], total: 0, dropped: 0, last: null, rule: null, dest: [] });

export interface AddResult { series: Series; bits: TsBits | null; error: string | null; note: string }
/** TS.ADD at a timestamp later than or equal to the last one. Returns a new series. */
export function tsAdd(s0: Series, ts: number, v: number): AddResult {
  const s: Series = { ...s0, chunks: s0.chunks.map((c) => ({ ...c, samples: [...c.samples] })), dest: [...s0.dest], rule: s0.rule && { ...s0.rule } };
  if (s.last && ts < s.last[0]) return { series: s0, bits: null, error: "this lab only appends: the timestamp is older than the last sample", note: "" };
  if (s.last && ts === s.last[0]) return duplicate(s, s0, ts, v);
  let note = "";
  let c = s.chunks[s.chunks.length - 1];
  let bits: TsBits | null = null;
  if (c) {
    const delta = ts - c.prevTs;
    const dd = delta - c.prevDelta;
    const tb = tsBitsFor(dd);
    const vb = valBitsFor(v, c.prevVal, c.lead, c.trail);
    if (c.bits + tb + vb.bits <= s.chunkBytes * 8) {
      Object.assign(c, { bits: c.bits + tb + vb.bits, prevTs: ts, prevDelta: delta, prevVal: v, lead: vb.lead, trail: vb.trail });
      c.samples.push([ts, v]);
      bits = { dd, tsBits: tb, xor: vb.xor, valBits: vb.bits };
    } else c = undefined as unknown as Chunk;
  }
  if (!c) {
    // The first sample of a chunk sits uncompressed in its header.
    s.chunks.push({ start: ts, samples: [[ts, v]], bits: 0, prevTs: ts, prevDelta: 0, prevVal: v, lead: 32, trail: 32 });
    note = s.chunks.length > 1 ? `The chunk is full, so Redis started a new one.` : "Redis started the first chunk.";
  }
  s.total++;
  s.last = [ts, v];
  if (s.rule) compact(s, ts, v);
  if (s.retention > 0) {
    const min = ts > s.retention ? ts - s.retention : 0;
    while (s.chunks.length > 1 && s.chunks[0].samples[s.chunks[0].samples.length - 1][0] < min) {
      const gone = s.chunks.shift() as Chunk;
      s.dropped += gone.samples.length;
      s.total -= gone.samples.length;
      note = `All ${gone.samples.length} samples of the oldest chunk are too old now. Redis deleted the whole chunk.`;
    }
  }
  return { series: s, bits, error: null, note };
}

function duplicate(s: Series, s0: Series, ts: number, v: number): AddResult {
  const c = s.chunks[s.chunks.length - 1];
  const old = c.samples[c.samples.length - 1][1];
  const policy = s.duplicate;
  if (policy === "block") return { series: s0, bits: null, error: "TSDB: Error at upsert, update is not supported when DUPLICATE_POLICY is set to BLOCK mode", note: "" };
  const nv = { first: old, last: v, min: Math.min(old, v), max: Math.max(old, v), sum: old + v }[policy];
  c.samples[c.samples.length - 1] = [ts, nv];
  s.last = [ts, nv];
  // The bucket that is still open counts with the new number, as in upsertCompaction().
  if (s.rule?.open) s.rule.open = { start: s.rule.open.start, values: [...s.rule.open.values.slice(0, -1), nv] };
  return { series: s, bits: null, error: null, note: `The stored number is now ${nv}.` };
}

function compact(s: Series, ts: number, v: number) {
  const r = s.rule as NonNullable<Series["rule"]>;
  const start = ts - (((ts % r.bucket) + r.bucket) % r.bucket);
  if (r.open && start > r.open.start) {
    const xs = r.open.values;
    const out = { avg: xs.reduce((a, b) => a + b, 0) / xs.length, min: Math.min(...xs), max: Math.max(...xs), sum: xs.reduce((a, b) => a + b, 0), count: xs.length, last: xs[xs.length - 1] }[r.agg];
    s.dest.push([r.open.start, Math.round(out * 1000) / 1000]);
    r.open = null;
  }
  r.open = r.open ? { start: r.open.start, values: [...r.open.values, v] } : { start, values: [v] };
}

/** Samples a query can return: those inside the retention window. Older samples in a live chunk are hidden. */
export function visible(s: Series): [number, number][] {
  const all = s.chunks.flatMap((c) => c.samples);
  if (!s.retention || !s.last) return all;
  const min = s.last[0] > s.retention ? s.last[0] - s.retention : 0;
  return all.filter(([t]) => t >= min);
}
export const totalBits = (s: Series) => s.chunks.reduce((n, c) => n + c.bits + 128, 0);

export type Clock = "regular" | "jittery";
export type Shape = "steady" | "drift" | "noisy";
/** The i-th reading of a made-up sensor: every second, or with jitter; a value that repeats, drifts by 0.1 or wanders. */
export function reading(i: number, clock: Clock, shape: Shape, jitter = 30): [number, number] {
  const rng = makeRng(9001 + i);
  const ts = 1_000_000 + i * 1000 + (clock === "jittery" && i > 0 ? Math.round((rng() * 2 - 1) * jitter) : 0);
  const v = shape === "steady" ? 21.5 : shape === "drift" ? Math.round((21.5 + Math.floor(i / 5) * 0.1) * 10) / 10 : Math.round((20 + rng() * 5) * 1000) / 1000;
  return [ts, v];
}
