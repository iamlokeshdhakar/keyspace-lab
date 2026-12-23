/** What the command files in this folder share. They register through `def` so that commands.ts stays the only table. */
import type { CommandSpec, Group } from "../commands";
import { RedisError, type MiniRedis, type StringVal } from "../redis";
import { sdsAppend, sdsNew } from "../sizes";
import { parseDouble, parseI64 } from "../util";

export type Def = (usage: string, arity: number, group: Group, complexity: string, summary: string, flags: "" | "w" | "wm", run: CommandSpec["run"]) => void;

export const SYNTAX = "ERR syntax error";
export const NOT_INT = "ERR value is not an integer or out of range";
export const fail = (m: string): never => {
  throw new RedisError(m);
};
export const i64 = (s: string, m = NOT_INT): bigint => parseI64(s) ?? fail(m);
export const num = (s: string, m = NOT_INT): number => Number(i64(s, m));
export const dbl = (s: string, m = "ERR value is not a valid float"): number => parseDouble(s) ?? fail(m);
export const up = (s: string) => s.toUpperCase();

/** Binary strings hold one byte per character. These two convert to and from real bytes. */
export function bytesOf(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export function strOf(b: ArrayLike<number>): string {
  let out = "";
  for (let i = 0; i < b.length; i += 4096) out += String.fromCharCode(...Array.prototype.slice.call(b, i, i + 4096));
  return out;
}

export const stringAt = (r: MiniRedis, k: string, mode: "read" | "write" = "read") => r.typed(k, "string", mode);

/** sdsgrowzero on a private copy: what SETBIT and BITFIELD do before they touch a byte. */
export function growTo(r: MiniRedis, key: string, len: number): { v: StringVal; grew: number } {
  let v = stringAt(r, key, "write");
  if (!v) {
    v = { type: "string", enc: "raw", s: "\0".repeat(len), sds: sdsNew(len) };
    r.put(key, v);
    r.note(`The key didn't exist. Redis created it with ${len.toLocaleString("en-US")} ${len === 1 ? "byte" : "bytes"} full of zeros, enough to reach this bit.`);
    return { v, grew: len };
  }
  const sds = r.makeRaw(v);
  const add = Math.max(0, len - v.s.length);
  if (add) {
    v.sds = sdsAppend(sds, add).sds;
    v.s = v.s.padEnd(len, "\0");
    r.note(`The value was too short to have this bit. Redis added ${add.toLocaleString("en-US")} ${add === 1 ? "byte" : "bytes"} full of zeros at the end.`);
  }
  return { v, grew: add };
}
/** Stores new content of the same or another length, keeping the allocation figures in step. */
export function setContent(v: StringVal, s: string): void {
  if (s.length > v.s.length) v.sds = sdsAppend(v.sds ?? sdsNew(v.s.length), s.length - v.s.length).sds;
  else if (v.sds) v.sds = { ...v.sds, len: s.length };
  v.s = s;
}
