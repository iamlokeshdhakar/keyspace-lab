/**
 * Shared helpers for the simulator.
 *
 * Every string held by the simulated server is a "binary string": one JS char per byte.
 * That keeps STRLEN, GETRANGE and the memory maths byte-accurate, the way Redis is.
 */

export function toBytes(s: string): string {
  let out = "";
  for (const b of new TextEncoder().encode(s)) out += String.fromCharCode(b);
  return out;
}

export function fromBytes(s: string): string {
  const arr = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) arr[i] = s.charCodeAt(i) & 0xff;
  return new TextDecoder().decode(arr);
}

/** Small seeded generator (mulberry32) so labs and tests replay identically. */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 32-bit FNV-1a with a final mix. Stands in for Redis's randomly seeded SipHash-1-2. */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

/** Splits a line the way redis-cli does (sdssplitargs in sds.c). Returns null on unbalanced quotes. */
export function splitArgs(line: string): string[] | null {
  const args: string[] = [];
  let i = 0;
  const n = line.length;
  while (true) {
    while (i < n && /\s/.test(line[i])) i++;
    if (i >= n) return args;
    let cur = "";
    let inDouble = false;
    let inSingle = false;
    let done = false;
    while (!done) {
      const c = line[i];
      if (inDouble) {
        if (i >= n) return null;
        if (c === "\\" && line[i + 1] === "x" && /^[0-9a-fA-F]{2}$/.test(line.slice(i + 2, i + 4))) {
          cur += String.fromCharCode(parseInt(line.slice(i + 2, i + 4), 16));
          i += 3;
        } else if (c === "\\" && i + 1 < n) {
          i++;
          const e = String.fromCodePoint(line.codePointAt(i) as number);
          i += e.length - 1;
          const map: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", a: "\x07" };
          cur += toBytes(map[e] ?? e);
        } else if (c === '"') {
          if (i + 1 < n && !/\s/.test(line[i + 1])) return null;
          done = true;
        } else {
          const cp = String.fromCodePoint(line.codePointAt(i) as number);
          cur += toBytes(cp);
          i += cp.length - 1;
        }
      } else if (inSingle) {
        if (i >= n) return null;
        if (c === "\\" && line[i + 1] === "'") {
          i++;
          cur += "'";
        } else if (c === "'") {
          if (i + 1 < n && !/\s/.test(line[i + 1])) return null;
          done = true;
        } else {
          const cp = String.fromCodePoint(line.codePointAt(i) as number);
          cur += toBytes(cp);
          i += cp.length - 1;
        }
      } else {
        if (i >= n || /\s/.test(c)) done = true;
        else if (c === '"') inDouble = true;
        else if (c === "'") inSingle = true;
        else {
          // Keep surrogate pairs together so UTF-8 encoding is right.
          const cp = String.fromCodePoint(line.codePointAt(i) as number);
          cur += toBytes(cp);
          i += cp.length - 1;
        }
      }
      if (i < n) i++;
    }
    args.push(cur);
  }
}

/** Quotes a binary string the way redis-cli prints a bulk reply (sdscatrepr). */
export function repr(s: string): string {
  let out = '"';
  for (const c of s) {
    const code = c.charCodeAt(0);
    if (c === "\\" || c === '"') out += "\\" + c;
    else if (c === "\n") out += "\\n";
    else if (c === "\r") out += "\\r";
    else if (c === "\t") out += "\\t";
    else if (c === "\x07") out += "\\a";
    else if (c === "\b") out += "\\b";
    else if (code < 32 || code > 126) out += "\\x" + code.toString(16).padStart(2, "0");
    else out += c;
  }
  return out + '"';
}

/** Matches one character against the pattern at p. Returns where the pattern goes on, or -1. */
function matchOne(pattern: string, p: number, ch: string): number {
  const c = pattern[p];
  if (c === "?") return p + 1;
  if (c === "[") {
    p++;
    const not = pattern[p] === "^";
    if (not) p++;
    let match = false;
    while (p < pattern.length && pattern[p] !== "]") {
      if (pattern[p] === "\\" && p + 1 < pattern.length) {
        p++;
        if (pattern[p] === ch) match = true;
      } else if (pattern[p + 1] === "-" && p + 2 < pattern.length) {
        let a = pattern[p];
        let b = pattern[p + 2];
        if (a > b) [a, b] = [b, a];
        if (ch >= a && ch <= b) match = true;
        p += 2;
      } else if (pattern[p] === ch) match = true;
      p++;
    }
    return match === not ? -1 : p + 1;
  }
  if (c === "\\" && p + 1 < pattern.length) p++;
  return pattern[p] === ch ? p + 1 : -1;
}

/** Glob matching used by KEYS, SCAN MATCH and CONFIG GET (stringmatchlen in util.c). */
export function globMatch(pattern: string, str: string, nocase = false): boolean {
  if (nocase) {
    pattern = pattern.toLowerCase();
    str = str.toLowerCase();
  }
  // After a mismatch only the last star is tried again, one character further on. That is enough, and it
  // keeps a pattern with many stars from taking for ever.
  let p = 0;
  let s = 0;
  let star = -1;
  let from = 0;
  while (s < str.length || p < pattern.length) {
    if (pattern[p] === "*") {
      star = ++p;
      from = s;
      if (p === pattern.length) return true;
      continue;
    }
    const next = s < str.length && p < pattern.length ? matchOne(pattern, p, str[s]) : -1;
    if (next !== -1) {
      p = next;
      s++;
    } else if (star !== -1 && from < str.length) {
      p = star;
      s = ++from;
    } else return false;
  }
  return true;
}

export const I64_MAX = 9223372036854775807n;
export const I64_MIN = -9223372036854775808n;

/** Strict integer parse: no spaces, no plus sign, no leading zeros (string2ll in util.c). */
export function parseI64(s: string): bigint | null {
  if (!/^(0|-?[1-9][0-9]{0,18})$/.test(s)) return null;
  const v = BigInt(s);
  return v >= I64_MIN && v <= I64_MAX ? v : null;
}

/** Score parse for sorted sets and INCRBYFLOAT. */
export function parseDouble(s: string): number | null {
  if (s === "" || /\s/.test(s)) return null;
  const l = s.toLowerCase();
  if (/^\+?(inf|infinity)$/.test(l)) return Infinity;
  if (/^-(inf|infinity)$/.test(l)) return -Infinity;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(l)) return null;
  const v = Number(l);
  return Number.isNaN(v) ? null : v;
}

/** Double to string as replies show it (%.17g style shortest form for the values the labs use). */
export function fmtDouble(v: number): string {
  if (v === Infinity) return "inf";
  if (v === -Infinity) return "-inf";
  if (Object.is(v, -0)) return "-0";
  if (Number.isInteger(v) && Math.abs(v) < 1e17) return BigInt(v).toString();
  return String(v).replace(/e\+?(-?)(\d)$/, (_, s, d) => `e${s || "+"}0${d}`);
}
