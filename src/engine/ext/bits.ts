/** Bitmap commands, after bitops.c. A bitmap is an ordinary string whose bits are addressed one by one. */
import { arr, err, int, NIL, type Reply } from "../reply";
import type { MiniRedis } from "../redis";
import { sdsNew } from "../sizes";
import { parseI64 } from "../util";
import { bytesOf, fail, growTo, i64, num, setContent, stringAt, strOf, SYNTAX, up, type Def } from "./kit";

/** proto-max-bulk-len is 512 MB, so the last addressable bit is 2^32 - 1. */
export const MAX_BIT = 2 ** 32 - 1;
/** The page keeps every byte, so the lab stops at 1 MB. */
const LAB_BITS = 8 * 1024 * 1024;
const OFFSET = "ERR bit offset is not an integer or out of range";
const FIELD = "ERR Invalid bitfield type. Use something like i16 u8. Note that u64 is not supported but i64 is.";

/** getBitOffsetFromArgument. `#3` with a width of 8 means bit 24. */
function bitOffset(s: string, width = 0): number {
  const hash = width > 0 && s.startsWith("#");
  let v = i64(hash ? s.slice(1) : s, OFFSET);
  if (hash) v *= BigInt(width);
  if (v < 0n || v > BigInt(MAX_BIT)) fail(OFFSET);
  return Number(v);
}
const labLimit = (bit: number) => (bit >= LAB_BITS ? fail(`LAB offsets from ${LAB_BITS.toLocaleString("en-US")} up are blocked so the page stays responsive. Redis would allocate ${(Math.floor(bit / 8) + 1).toLocaleString("en-US")} bytes`) : bit);

export const popcount = (b: number) => {
  let n = 0;
  for (let x = b; x; x &= x - 1) n++;
  return n;
};
export const bitAt = (s: string, bit: number) => ((s.charCodeAt(Math.floor(bit / 8)) || 0) >> (7 - (bit % 8))) & 1;

/** BITCOUNT and BITPOS share this: turns start and end into a closed range of bits, or null when it is empty. */
function bitRange(len: number, start: bigint, end: bigint, isBit: boolean): [number, number] | null {
  const total = BigInt(len) * (isBit ? 8n : 1n);
  if (start < 0n) start += total;
  if (end < 0n) end += total;
  if (start < 0n) start = 0n;
  if (end < 0n) end = 0n;
  if (end >= total) end = total - 1n;
  if (start > end) return null;
  return isBit ? [Number(start), Number(end)] : [Number(start) * 8, Number(end) * 8 + 7];
}
const unit = (s: string | undefined) => (s === undefined || up(s) === "BYTE" ? false : up(s) === "BIT" ? true : fail(SYNTAX));

export type BitOp = "AND" | "OR" | "XOR" | "NOT" | "DIFF" | "DIFF1" | "ANDOR" | "ONE";
/** One byte of BITOP. The first operand is special for DIFF, DIFF1 and ANDOR. */
export function bitopByte(op: BitOp, b: number[]): number {
  const rest = b.slice(1).reduce((x, y) => x | y, 0);
  switch (op) {
    case "AND": return b.reduce((x, y) => x & y);
    case "OR": return b[0] | rest;
    case "XOR": return b.reduce((x, y) => x ^ y);
    case "NOT": return ~b[0] & 255;
    case "DIFF": return b[0] & ~rest & 255;
    case "DIFF1": return ~b[0] & rest & 255;
    case "ANDOR": return b[0] & rest;
    case "ONE": {
      let seen = 0;
      let twice = 0;
      for (const x of b) {
        twice |= seen & x;
        seen |= x;
      }
      return seen & ~twice;
    }
  }
}

/* --------------------------------------------------------------- BITFIELD */

type Overflow = "WRAP" | "SAT" | "FAIL";
interface FieldOp {
  op: "GET" | "SET" | "INCRBY";
  signed: boolean;
  bits: number;
  offset: number;
  value: bigint;
  owtype: Overflow;
}
export function readField(s: string, offset: number, bits: number, signed: boolean): bigint {
  let v = 0n;
  for (let i = 0; i < bits; i++) v = (v << 1n) | BigInt(bitAt(s, offset + i));
  return signed ? BigInt.asIntN(bits, v) : v;
}
function writeField(b: Uint8Array, offset: number, bits: number, value: bigint): void {
  const v = BigInt.asUintN(bits, value);
  for (let i = 0; i < bits; i++) {
    const at = offset + i;
    const mask = 1 << (7 - (at % 8));
    if ((v >> BigInt(bits - 1 - i)) & 1n) b[at >> 3] |= mask;
    else b[at >> 3] &= ~mask;
  }
}
/** checkSignedBitfieldOverflow and its unsigned twin. Returns null when nothing should be written. */
export function applyOverflow(v: bigint, bits: number, signed: boolean, how: Overflow): { value: bigint | null; overflow: boolean } {
  const max = signed ? (1n << BigInt(bits - 1)) - 1n : (1n << BigInt(bits)) - 1n;
  const min = signed ? -max - 1n : 0n;
  if (v >= min && v <= max) return { value: v, overflow: false };
  if (how === "FAIL") return { value: null, overflow: true };
  if (how === "SAT") return { value: v > max ? max : min, overflow: true };
  return { value: signed ? BigInt.asIntN(bits, v) : BigInt.asUintN(bits, v), overflow: true };
}
function parseField(a: string[]): FieldOp[] {
  const ops: FieldOp[] = [];
  let owtype: Overflow = "WRAP";
  for (let j = 2; j < a.length; j++) {
    const left = a.length - j - 1;
    const o = up(a[j]);
    if (o === "OVERFLOW" && left >= 1) {
      const w = up(a[++j]);
      if (w !== "WRAP" && w !== "SAT" && w !== "FAIL") fail("ERR Invalid OVERFLOW type specified");
      owtype = w as Overflow;
      continue;
    }
    if (!((o === "GET" && left >= 2) || ((o === "SET" || o === "INCRBY") && left >= 3))) fail(SYNTAX);
    const signed = a[j + 1][0] === "i";
    const bits = parseI64(a[j + 1].slice(1));
    if ((!signed && a[j + 1][0] !== "u") || bits === null || bits < 1n || bits > (signed ? 64n : 63n)) return fail(FIELD);
    const offset = bitOffset(a[j + 2], Number(bits));
    ops.push({ op: o as FieldOp["op"], signed, bits: Number(bits), offset, value: o === "GET" ? 0n : i64(a[j + 3]), owtype });
    j += o === "GET" ? 2 : 3;
  }
  return ops;
}
function bitfield(r: MiniRedis, a: string[], readonly: boolean): Reply {
  const ops = parseField(a);
  const writes = ops.filter((o) => o.op !== "GET");
  if (writes.length && readonly) return err("ERR BITFIELD_RO only supports the GET subcommand");
  if (!writes.length) {
    const s = stringAt(r, a[1])?.s ?? "";
    return arr(ops.map((o) => int(readField(s, o.offset, o.bits, o.signed))));
  }
  const last = labLimit(Math.max(...writes.map((o) => o.offset + o.bits - 1)));
  const { v, grew } = growTo(r, a[1], (last >> 3) + 1);
  const b = bytesOf(v.s);
  let changes = 0;
  const out = ops.map((o): Reply => {
    const from = Math.floor(o.offset / 8);
    const old = readField(strOf(b.subarray(from, from + 9)), o.offset % 8, o.bits, o.signed);
    if (o.op === "GET") return int(old);
    const want = o.op === "SET" && !o.signed ? BigInt.asUintN(64, o.value) : o.op === "SET" ? o.value : old + o.value;
    const res = applyOverflow(want, o.bits, o.signed, o.owtype);
    if (res.overflow)
      r.note(
        res.value === null
          ? `The result doesn't fit into ${o.bits} bits (type ${o.signed ? "i" : "u"}${o.bits}). With OVERFLOW FAIL, Redis keeps the old number and answers nil.`
          : `The result doesn't fit into ${o.bits} bits (type ${o.signed ? "i" : "u"}${o.bits}). With OVERFLOW ${o.owtype}, Redis stores ${res.value} instead.`,
      );
    if (res.value === null) return NIL;
    writeField(b, o.offset, o.bits, res.value);
    if (grew || old !== res.value) changes++;
    return int(o.op === "SET" ? old : res.value);
  });
  setContent(v, strOf(b));
  if (changes) r.changed(a[1]);
  return arr(out);
}

export function registerBits(def: Def): void {
  def("SETBIT key offset 0|1", 4, "bitmap", "O(1), plus the growth of the string", "Set one bit and return the old one", "wm", (r, a) => {
    const at = bitOffset(a[2]);
    const on = parseI64(a[3]);
    if (on !== 0n && on !== 1n) return err("ERR bit is not an integer or out of range");
    stringAt(r, a[1], "write");
    labLimit(at);
    const { v, grew } = growTo(r, a[1], (at >> 3) + 1);
    const old = bitAt(v.s, at);
    if (!grew && old === Number(on)) return int(old);
    const mask = 1 << (7 - (at % 8));
    const byte = v.s.charCodeAt(at >> 3);
    v.s = v.s.slice(0, at >> 3) + String.fromCharCode(on ? byte | mask : byte & ~mask) + v.s.slice((at >> 3) + 1);
    r.changed(a[1]);
    return int(old);
  });
  def("GETBIT key offset", 3, "bitmap", "O(1)", "Read one bit. Past the end it is 0", "", (r, a) => {
    const at = bitOffset(a[2]);
    return int(bitAt(stringAt(r, a[1])?.s ?? "", at));
  });
  def("BITCOUNT key [start end [BYTE|BIT]]", -2, "bitmap", "O(N) in the bytes read", "Count the bits that are 1", "", (r, a) => {
    // Redis 7.0 answered 0 for a missing key before it looked at the range.
    if (r.profile === "7.0" && !stringAt(r, a[1])) return int(0);
    const ranged = a.length === 4 || a.length === 5;
    if (!ranged && a.length !== 2) return err(SYNTAX);
    const [s, e] = ranged ? [i64(a[2]), i64(a[3])] : [0n, -1n];
    const backwards = s < 0n && e < 0n && s > e;
    if (r.profile === "7.0" && backwards) return int(0);
    const isBit = unit(a[4]);
    const v = stringAt(r, a[1]);
    if (!v || backwards) return int(0);
    const g = bitRange(v.s.length, s, e, isBit);
    if (!g) return int(0);
    const [from, to] = g;
    let n = 0;
    for (let b = from >> 3; b <= to >> 3; b++) {
      let x = v.s.charCodeAt(b);
      if (b === from >> 3) x &= 255 >> (from % 8);
      if (b === to >> 3) x &= (255 << (7 - (to % 8))) & 255;
      n += popcount(x);
    }
    r.note(`Redis counted the bits that are 1. For that it read ${((to >> 3) - (from >> 3) + 1).toLocaleString("en-US")} ${to >> 3 === from >> 3 ? "byte" : "bytes"}.`);
    return int(n);
  });
  def("BITPOS key bit [start [end [BYTE|BIT]]]", -3, "bitmap", "O(N) in the bytes read", "Find the first 0 or 1", "", (r, a) => {
    const bit = num(a[2]);
    if (bit !== 0 && bit !== 1) return err("ERR The bit argument must be 1 or 0.");
    if (r.profile === "7.0" && !stringAt(r, a[1])) return int(bit ? -1 : 0);
    if (a.length > 6) return err(SYNTAX);
    const s = a.length > 3 ? i64(a[3]) : 0n;
    const isBit = unit(a[5]);
    const e = a.length > 4 ? i64(a[4]) : -1n;
    const v = stringAt(r, a[1]);
    if (!v) return int(bit ? -1 : 0);
    const g = v.s.length ? bitRange(v.s.length, s, e, isBit) : null;
    if (!g) return int(-1);
    for (let i = g[0]; i <= g[1]; i++) if (bitAt(v.s, i) === bit) return int(i);
    // Without an end, the string counts as padded with zeros on the right.
    return int(bit === 0 && a.length <= 4 ? g[1] + 1 : -1);
  });
  def("BITOP AND|OR|XOR|NOT|DIFF|DIFF1|ANDOR|ONE destkey key [key ...]", -4, "bitmap", "O(N) in the longest string", "Combine whole bitmaps and store the result", "wm", (r, a) => {
    const op = up(a[1]) as BitOp;
    const known = r.profile === "7.0" ? ["AND", "OR", "XOR", "NOT"] : ["AND", "OR", "XOR", "NOT", "DIFF", "DIFF1", "ANDOR", "ONE"];
    if (!known.includes(op)) return err(SYNTAX);
    if (op === "NOT" && a.length !== 4) return err("ERR BITOP NOT must be called with a single source key.");
    if (["DIFF", "DIFF1", "ANDOR"].includes(op) && a.length < 5) return err(`ERR BITOP ${op} must be called with at least two source keys.`);
    const src = a.slice(3).map((k) => stringAt(r, k)?.s ?? "");
    const len = Math.max(...src.map((s) => s.length));
    if (!len) {
      r.remove(a[2]);
      return int(0);
    }
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) out[i] = bitopByte(op, src.map((s) => s.charCodeAt(i) || 0));
    r.put(a[2], { type: "string", enc: "raw", s: strOf(out), sds: sdsNew(len) });
    r.note(`Redis went through ${src.length === 1 ? "one string" : `${src.length} strings at the same time`}, ${len.toLocaleString("en-US")} ${len === 1 ? "byte" : "bytes"} long.${src.length === 1 ? "" : " Where a string is shorter than the others, the missing bytes count as zeros."}`);
    return int(len);
  });
  def("BITRANGEINTARRAY key start end [BYTE|BIT] [LIMIT count] [ZEROS]", -4, "bitmap", "O(N) in the bytes of the range", "List the positions of the ones in a range (since 8.12)", "", (r, a) => {
    if (r.profile === "7.0") return err(`ERR unknown command '${a[0]}', with args beginning with: ${a.slice(1).map((x) => `'${x}'`).join(" ")}`);
    const [s, e] = [i64(a[2]), i64(a[3])];
    let isBit = false;
    let want = 1;
    let limit = Infinity;
    for (let j = 4; j < a.length; j++) {
      const o = up(a[j]);
      if (o === "BIT" || o === "BYTE") isBit = o === "BIT";
      else if (o === "ZEROS") want = 0;
      else if (o === "LIMIT" && a[j + 1] !== undefined) {
        limit = num(a[++j]);
        if (limit < 0) return err("ERR LIMIT can't be negative");
      } else return err(SYNTAX);
    }
    const v = stringAt(r, a[1]);
    const g = v?.s.length && !(s < 0n && e < 0n && s > e) ? bitRange(v.s.length, s, e, isBit) : null;
    const out: number[] = [];
    if (!v || !g || limit === 0) return arr([]);
    let end = g[1];
    for (let i = g[0]; i <= end; i++) {
      if (bitAt(v.s, i) !== want) continue;
      out.push(i);
      // With byte ranges a page is rounded up to the end of the byte that holds its last hit.
      if (out.length === limit) end = isBit ? i : i | 7;
    }
    return arr(out.map((x) => int(x)));
  });
  def("BITFIELD key [GET type offset | [OVERFLOW WRAP|SAT|FAIL] SET type offset value | INCRBY type offset increment ...]", -2, "bitmap", "O(1) per operation", "Read and write small integers inside a string", "wm", (r, a) => bitfield(r, a, false));
  def("BITFIELD_RO key [GET type offset ...]", -2, "bitmap", "O(1) per operation", "The read-only half of BITFIELD", "", (r, a) => bitfield(r, a, true));
}
