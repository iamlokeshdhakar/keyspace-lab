/** Feeds a HyperLogLog in the simulator and keeps the true count beside it. */
import { MiniRedis } from "@/engine/redis";
import { bytesOf } from "@/engine/ext/kit";
import { estimate, isDense, opcodes, patLen, REGISTERS, registers, type Opcode } from "@/engine/ext/hll";

export interface HllState {
  redis: MiniRedis;
  /** Users so far, per key. User numbers from 0 up, so the true count is known without storing them. */
  seen: Record<string, [number, number][]>;
  points: { n: number; estimate: number }[];
  last: string;
}
export const initHll = (): HllState => ({ redis: new MiniRedis({ now: () => 0 }), seen: { mon: [], tue: [] }, points: [], last: "" });

/** Size of a union of number ranges. */
export function unionSize(rs: [number, number][]): number {
  let n = 0;
  let end = -1;
  for (const [a, b] of rs.slice().sort((x, y) => x[0] - y[0])) {
    n += Math.max(0, b - Math.max(a, end));
    end = Math.max(end, b);
  }
  return n;
}
export const trueCount = (s: HllState, keys: string[]) => unionSize(keys.flatMap((k) => s.seen[k] ?? []));
/** What PFCOUNT answers for these keys: the largest value per register, then the estimator. Reads only. */
export function estimateOf(s: HllState, keys: string[]): number {
  const max = new Uint8Array(REGISTERS);
  for (const k of keys) inspect(s.redis, k)?.registers.forEach((v, i) => v > max[i] && (max[i] = v));
  return estimate(max);
}

export type HllAction = { type: "visit"; key: "mon" | "tue"; from: number; n: number } | { type: "merge" } | { type: "reset" };
export function hllReducer(s: HllState, a: HllAction): HllState {
  if (a.type === "reset") return initHll();
  // The server is rebuilt from its bytes, so an earlier state is never changed.
  const redis = new MiniRedis({ now: () => 0 });
  for (const kv of s.redis.db.values()) if (kv.value.type === "string") redis.db.set(kv.key, { ...kv, value: { ...kv.value } });
  const next = { ...s, redis };
  if (a.type === "merge") {
    redis.call(["PFMERGE", "both", "mon", "tue"]);
    return { ...next, last: "Redis combined both days.", seen: { ...s.seen, both: [...s.seen.mon, ...s.seen.tue, ...(s.seen.both ?? [])] } };
  }
  let changed = 0;
  for (let i = 0; i < a.n; i += 1000) {
    const batch = Array.from({ length: Math.min(1000, a.n - i) }, (_, j) => `user:${a.from + i + j}`);
    const r = redis.call(["PFADD", a.key, ...batch]).reply;
    if (r.t === "int" && r.v === 1n) changed++;
  }
  const seen = { ...s.seen, [a.key]: [...s.seen[a.key], [a.from, a.from + a.n] as [number, number]] };
  const after = { ...next, seen };
  const point = { n: trueCount(after, [a.key]), estimate: estimateOf(after, [a.key]) };
  return { ...after, last: `${a.n === 1 ? "One user" : `${a.n.toLocaleString("en-US")} users`} added to ${a.key}. ${changed ? "At least one register changed." : "No register changed, so the number stays the same."}`, points: a.key === "mon" ? [...s.points, point] : s.points };
}

/** The value of one key as registers and, while sparse, as opcodes. */
export function inspect(redis: MiniRedis, key: string): { dense: boolean; bytes: number; registers: Uint8Array; ops: Opcode[] } | null {
  const v = redis.lookup(key, "peek")?.value;
  if (v?.type !== "string") return null;
  const b = bytesOf(v.s);
  const regs = registers(b);
  return regs ? { dense: isDense(b), bytes: b.length, registers: regs, ops: isDense(b) ? [] : opcodes(b) } : null;
}
/** The 64 bits of a hash, lowest first, which is the order hllPatLen reads them in. */
export function hashBits(ele: string): { bits: number[]; index: number; count: number } {
  const { hash, index, count: run } = patLen(ele);
  return { bits: Array.from({ length: 64 }, (_, i) => Number((hash >> BigInt(i)) & 1n)), index, count: run };
}
