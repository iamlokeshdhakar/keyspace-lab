/**
 * HyperLogLog, after hyperloglog.c: the same hash, the same registers, the same sparse opcodes and the same
 * estimator, so counts match a real server exactly.
 */
import { int, OK } from "../reply";
import type { MiniRedis, StringVal } from "../redis";
import { sdsNew } from "../sizes";
import { bytesOf, fail, setContent, stringAt, strOf, type Def } from "./kit";

export const REGISTERS = 16384;
export const HDR = 16;
export const DENSE_SIZE = HDR + (REGISTERS * 6) / 8;
const Q = 50;
const ALPHA_INF = 0.721347520444481703680;
const INVALID = "WRONGTYPE Key is not a valid HyperLogLog string value.";
const CORRUPT = "INVALIDOBJ Corrupted HLL object detected";
const M64 = (1n << 64n) - 1n;

/** MurmurHash64A with the seed Redis uses. */
export function murmur64(ele: string, seed = 0xadc83b19n): bigint {
  const m = 0xc6a4a7935bd1e995n;
  const len = ele.length;
  let h = seed ^ ((BigInt(len) * m) & M64);
  const whole = len - (len & 7);
  for (let i = 0; i < whole; i += 8) {
    let k = 0n;
    for (let j = 7; j >= 0; j--) k = (k << 8n) | BigInt(ele.charCodeAt(i + j));
    k = (k * m) & M64;
    k ^= k >> 47n;
    k = (k * m) & M64;
    h = ((h ^ k) * m) & M64;
  }
  if (len & 7) {
    for (let j = (len & 7) - 1; j >= 0; j--) h ^= BigInt(ele.charCodeAt(whole + j)) << BigInt(8 * j);
    h = (h * m) & M64;
  }
  h ^= h >> 47n;
  h = (h * m) & M64;
  return h ^ (h >> 47n);
}
/** hllPatLen: the low 14 bits pick the register, the rest gives the run of zeros plus the 1 that ends it. */
export function patLen(ele: string): { hash: bigint; index: number; count: number } {
  const hash = murmur64(ele);
  let rest = (hash >> 14n) | (1n << BigInt(Q));
  let count = 1;
  while (!(rest & 1n)) {
    count++;
    rest >>= 1n;
  }
  return { hash, index: Number(hash & 16383n), count };
}

/* ------------------------------------------------- registers and opcodes */

export function getDense(b: Uint8Array, i: number): number {
  const at = HDR + ((i * 6) >> 3);
  const fb = (i * 6) & 7;
  return ((b[at] >> fb) | ((b[at + 1] ?? 0) << (8 - fb))) & 63;
}
export function setDense(b: Uint8Array, i: number, v: number): void {
  const at = HDR + ((i * 6) >> 3);
  const fb = (i * 6) & 7;
  b[at] = (b[at] & ~(63 << fb)) | ((v << fb) & 255);
  if (at + 1 < b.length) b[at + 1] = (b[at + 1] & ~(63 >> (8 - fb))) | (v >> (8 - fb));
}
export interface Opcode {
  op: "ZERO" | "XZERO" | "VAL";
  /** Registers covered. */
  run: number;
  value: number;
  size: 1 | 2;
}
export function opcodeAt(b: ArrayLike<number>, p: number): Opcode {
  const x = b[p];
  if (x & 0x80) return { op: "VAL", run: (x & 3) + 1, value: ((x >> 2) & 31) + 1, size: 1 };
  if (x & 0x40) return { op: "XZERO", run: (((x & 63) << 8) | b[p + 1]) + 1, value: 0, size: 2 };
  return { op: "ZERO", run: (x & 63) + 1, value: 0, size: 1 };
}
export function opcodes(b: ArrayLike<number>): Opcode[] {
  const out: Opcode[] = [];
  for (let p = HDR; p < b.length; p += out[out.length - 1].size) out.push(opcodeAt(b, p));
  return out;
}
const val = (value: number, run: number) => 0x80 | ((value - 1) << 2) | (run - 1);
const zeros = (run: number) => (run > 64 ? [0x40 | ((run - 1) >> 8), (run - 1) & 255] : [run - 1]);

export const isDense = (b: ArrayLike<number>) => b[4] === 0;
export function emptyHll(): Uint8Array {
  return new Uint8Array([72, 89, 76, 76, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...zeros(REGISTERS)]);
}
/** Every register, whatever the encoding. null when a sparse body doesn't add up. */
export function registers(b: Uint8Array): Uint8Array | null {
  const out = new Uint8Array(REGISTERS);
  if (isDense(b)) {
    for (let i = 0; i < REGISTERS; i++) out[i] = getDense(b, i);
    return out;
  }
  let i = 0;
  for (const o of opcodes(b)) {
    if (o.op === "VAL") {
      if (i + o.run > REGISTERS) break;
      out.fill(o.value, i, i + o.run);
    }
    i += o.run;
  }
  return i === REGISTERS ? out : null;
}
export function toDense(b: Uint8Array): Uint8Array {
  if (isDense(b)) return b;
  const regs = registers(b) ?? fail(CORRUPT);
  const out = new Uint8Array(DENSE_SIZE);
  out.set(b.subarray(0, HDR));
  out[4] = 0;
  regs.forEach((v, i) => v && setDense(out, i, v));
  return out;
}

/** hllSparseSet and hllDenseSet. Returns the new bytes, or null when the register already held as much. */
export function setRegister(b: Uint8Array, index: number, count: number, maxSparse = 3000): Uint8Array | null {
  const dense = (from: Uint8Array) => {
    const d = toDense(from);
    if (getDense(d, index) >= count) return null;
    setDense(d, index, count);
    return d;
  };
  if (isDense(b) || count > 32) return dense(b);
  const body = Array.from(b.subarray(HDR));
  let p = 0;
  let prev = -1;
  let first = 0;
  let o = opcodeAt(body, 0);
  while (p < body.length) {
    o = opcodeAt(body, p);
    if (index <= first + o.run - 1) break;
    prev = p;
    p += o.size;
    first += o.run;
  }
  if (p >= body.length) return fail(CORRUPT);
  if (o.op === "VAL" && o.value >= count) return null;
  if (o.run === 1) body[p] = val(count, 1);
  else {
    const before = index - first;
    const after = first + o.run - 1 - index;
    const part = (n: number) => (n === 0 ? [] : o.op === "VAL" ? [val(o.value, n)] : zeros(n));
    const seq = [...part(before), val(count, 1), ...part(after)];
    if (seq.length > o.size && b.length + seq.length - o.size > maxSparse) return dense(b);
    body.splice(p, o.size, ...seq);
  }
  // Merge equal neighbours, looking at no more than five opcodes from the previous one.
  p = prev === -1 ? 0 : prev;
  for (let scan = 5; p < body.length && scan > 0; scan--) {
    const x = opcodeAt(body, p);
    if (x.op !== "VAL") {
      p += x.size;
      continue;
    }
    if (p + 1 < body.length && body[p + 1] & 0x80) {
      const y = opcodeAt(body, p + 1);
      if (x.value === y.value && x.run + y.run <= 4) {
        body.splice(p, 2, val(x.value, x.run + y.run));
        continue;
      }
    }
    p++;
  }
  const out = new Uint8Array(HDR + body.length);
  out.set(b.subarray(0, HDR));
  out.set(body, HDR);
  return out;
}

/* ------------------------------------------------------------- the count */

function sigma(x: number): number {
  if (x === 1) return Infinity;
  let y = 1;
  let z = x;
  let was: number;
  do {
    x *= x;
    was = z;
    z += x * y;
    y += y;
  } while (was !== z);
  return z;
}
function tau(x: number): number {
  if (x === 0 || x === 1) return 0;
  let y = 1;
  let z = 1 - x;
  let was: number;
  do {
    x = Math.sqrt(x);
    was = z;
    y *= 0.5;
    z -= (1 - x) ** 2 * y;
  } while (was !== z);
  return z / 3;
}
/** hllCount works from a histogram: how many registers hold 0, 1, 2 and so on. */
export function estimate(regs: ArrayLike<number>): number {
  const h = new Array<number>(64).fill(0);
  for (let i = 0; i < regs.length; i++) h[regs[i]]++;
  return estimateFrom(h, regs.length);
}
export function estimateFrom(h: number[], m = REGISTERS): number {
  let z = m * tau((m - h[Q + 1]) / m);
  for (let j = Q; j >= 1; j--) z = (z + h[j]) * 0.5;
  z += m * sigma(h[0] / m);
  return Math.round((ALPHA_INF * m * m) / z);
}
const cacheValid = (b: Uint8Array) => (b[15] & 0x80) === 0;
const invalidate = (b: Uint8Array) => {
  b[15] |= 0x80;
};

/* --------------------------------------------------------------- commands */

function check(v: StringVal): Uint8Array {
  const b = bytesOf(v.s);
  if (v.enc === "int" || b.length < HDR || !v.s.startsWith("HYLL") || b[4] > 1 || (b[4] === 0 && b.length !== DENSE_SIZE)) return fail(INVALID);
  return b;
}
const store = (r: MiniRedis, v: StringVal, b: Uint8Array) => {
  const grown = b.length === DENSE_SIZE && v.s.length !== DENSE_SIZE;
  r.makeRaw(v);
  setContent(v, strOf(b));
  // hllSparseToDense allocates the dense string at its exact size.
  if (grown) v.sds = sdsNew(DENSE_SIZE);
};
function create(r: MiniRedis, key: string): StringVal {
  const b = emptyHll();
  const v: StringVal = { type: "string", enc: "raw", s: strOf(b), sds: sdsNew(b.length) };
  r.put(key, v);
  return v;
}

export function registerHll(def: Def): void {
  def("PFADD key [element ...]", -2, "hyperloglog", "O(1) per element", "Add elements to an approximate count", "wm", (r, a) => {
    let v = stringAt(r, a[1], "write");
    let updated = 0;
    if (!v) {
      v = create(r, a[1]);
      updated++;
    }
    let b = check(v);
    const wasDense = isDense(b);
    const max = r.cfg("hll-sparse-max-bytes");
    try {
      for (const e of a.slice(2)) {
        const { index, count } = patLen(e);
        const next = setRegister(b, index, count, max);
        if (next) {
          b = next;
          updated++;
        }
      }
    } finally {
      // A damaged value can fail halfway. What was added before stays, as in Redis.
      if (updated) invalidate(b);
      store(r, v, b);
    }
    if (updated) {
      r.changed(a[1]);
      if (!wasDense && isDense(b)) r.note(`The small (sparse) form would need more than ${max.toLocaleString("en-US")} bytes, the limit in hll-sparse-max-bytes. So Redis changed to the full (dense) form: 16,384 counters of 6 bits, ${DENSE_SIZE.toLocaleString("en-US")} bytes in total. It stays in that form.`);
    } else {
      r.note("None of the counters (registers) changed. Redis has seen these elements before, or they tell it nothing new for its estimate.");
    }
    return int(updated > 0);
  });
  def("PFCOUNT key [key ...]", -2, "hyperloglog", "O(1) for one key, with a large constant; O(N) keys", "Estimate how many distinct elements were added", "", (r, a) => {
    if (a.length > 2) {
      const max = new Uint8Array(REGISTERS);
      for (const k of a.slice(1)) {
        const v = stringAt(r, k);
        if (!v) continue;
        (registers(check(v)) ?? fail(CORRUPT)).forEach((x, i) => x > max[i] && (max[i] = x));
      }
      r.note("You asked about several keys, so Redis first combined their counters (registers) in temporary memory. It doesn't save this result.");
      return int(estimate(max));
    }
    const v = stringAt(r, a[1]);
    if (!v) return int(0);
    const b = check(v);
    r.makeRaw(v);
    if (cacheValid(b)) {
      r.note("Redis had saved the last result in the first bytes of the value (its header), and nothing has changed since. So it didn't have to read the counters (registers).");
      let n = 0n;
      for (let i = 7; i >= 0; i--) n = (n << 8n) | BigInt(b[8 + i]);
      return int(n);
    }
    const n = estimate(registers(b) ?? fail(CORRUPT));
    let rest = BigInt(n);
    for (let i = 0; i < 8; i++, rest >>= 8n) b[8 + i] = Number(rest & 255n);
    store(r, v, b);
    r.changed(a[1]);
    r.note("The saved result was out of date. Redis read all counters (registers), calculated again, and saved the result in the first bytes of the value (its header).");
    return int(n);
  });
  def("PFMERGE destkey [sourcekey ...]", -2, "hyperloglog", "O(N) keys, with a large constant", "Merge several counts into one", "wm", (r, a) => {
    const max = new Uint8Array(REGISTERS);
    let dense = false;
    for (const k of a.slice(1)) {
      const src = stringAt(r, k);
      if (!src) continue;
      const b = check(src);
      dense ||= isDense(b);
      (registers(b) ?? fail(CORRUPT)).forEach((x, i) => x > max[i] && (max[i] = x));
    }
    const v = stringAt(r, a[1], "write") ?? create(r, a[1]);
    let b = check(v);
    if (dense) b = toDense(b);
    const limit = r.cfg("hll-sparse-max-bytes");
    max.forEach((x, i) => {
      if (x) b = setRegister(b, i, x, limit) ?? b;
    });
    invalidate(b);
    store(r, v, b);
    r.changed(a[1]);
    r.note("For each counter (register), Redis kept the largest number that it found in any of the keys. So an element that was in several keys counts only once.");
    return OK;
  });
}

