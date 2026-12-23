/**
 * Memory layout arithmetic, transcribed from Redis 8.12.2 and its bundled jemalloc 5.3.0.
 *
 * Sources: src/sds.c (sdsReqType, _sdsnewlen, _sdsMakeRoomFor), src/object.c (kvobjSet,
 * kvobjCreate, kvobjCreateEmbedString), src/listpack.c (lpEncodeGetType, lpEncodeBacklenBytes),
 * deps/Makefile (--with-lg-quantum=3) and deps/jemalloc .../sc.h (size classes).
 *
 * These are calculations for a 64-bit Linux build. They are estimates: a real process also
 * pays for arenas, thread caches, pages and client buffers.
 */
import { parseI64 } from "./util";

/** jemalloc size classes with an 8-byte quantum: 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160 ... */
export function sizeClass(n: number): number {
  if (n <= 8) return 8;
  if (n <= 64) return Math.ceil(n / 8) * 8;
  const base = 2 ** (Math.ceil(Math.log2(n)) - 1);
  const delta = base / 4;
  return base + Math.ceil((n - base) / delta) * delta;
}

export type SdsType = 5 | 8 | 16 | 32 | 64;

export function sdsHdrSize(t: SdsType): number {
  return { 5: 1, 8: 3, 16: 5, 32: 9, 64: 17 }[t];
}

function sdsMax(t: SdsType): number {
  return { 5: 31, 8: 255 - 3, 16: 65535 - 5, 32: 4294967295 - 9, 64: Number.MAX_SAFE_INTEGER }[t];
}

/** sdsReqType: the smallest header able to describe a string of this size. */
export function sdsReqType(n: number): SdsType {
  if (n < 32) return 5;
  if (n <= 256 - 3 - 1) return 8;
  if (n <= 65536 - 5 - 1) return 16;
  if (n <= 4294967296 - 9 - 1) return 32;
  return 64;
}

export interface Sds {
  type: SdsType;
  len: number;
  alloc: number;
  /** Bytes handed out by the allocator for this string. */
  bytes: number;
}

function adjust(type: SdsType, bytes: number): SdsType {
  return type !== 5 && bytes - sdsHdrSize(type) - 1 > sdsMax(type) ? sdsReqType(bytes - sdsHdrSize(type) - 1) : type;
}

/** _sdsnewlen */
export function sdsNew(len: number): Sds {
  let type = sdsReqType(len);
  if (type === 5 && len === 0) type = 8;
  const bytes = sizeClass(sdsHdrSize(type) + len + 1);
  type = adjust(type, bytes);
  return { type, len, alloc: type === 5 ? len : bytes - sdsHdrSize(type) - 1, bytes };
}

export const SDS_MAX_PREALLOC = 1024 * 1024;

/** _sdsMakeRoomFor with greedy = 1, then the append itself. */
export function sdsAppend(s: Sds, add: number): { sds: Sds; reallocated: boolean; requested: number } {
  const avail = s.type === 5 ? 0 : s.alloc - s.len;
  if (avail >= add) return { sds: { ...s, len: s.len + add }, reallocated: false, requested: 0 };
  let newlen = s.len + add;
  newlen = newlen < SDS_MAX_PREALLOC ? newlen * 2 : newlen + SDS_MAX_PREALLOC;
  let type = sdsReqType(newlen);
  if (type === 5) type = 8;
  const bytes = sizeClass(sdsHdrSize(type) + newlen + 1);
  type = adjust(type, bytes);
  return {
    sds: { type, len: s.len + add, alloc: bytes - sdsHdrSize(type) - 1, bytes },
    reallocated: true,
    requested: newlen,
  };
}

export const ROBJ = 16;
export const CACHE_LINE = 64;

/** Bytes requested for the kvobj header, optional expiry and the embedded key. */
export function kvobjBase(keyLen: number, hasExpire: boolean): number {
  // Keys of 128 bytes or more always reserve the 8-byte expiry slot.
  const expire = hasExpire || keyLen >= 128 ? 8 : 0;
  return ROBJ + expire + 1 + sdsHdrSize(sdsReqType(keyLen)) + keyLen + 1;
}

/** kvobjSet: is a small string value stored in the same allocation as its key? */
export function fitsEmbedded(keyLen: number, valLen: number): boolean {
  return ROBJ + 1 + (keyLen + 2) + (valLen + 4) <= CACHE_LINE;
}

/* ---------------------------------------------------------------- listpack */

export interface LpEntrySize {
  kind: string;
  encoding: number;
  data: number;
  backlen: number;
  total: number;
}

function backlenBytes(l: number): number {
  if (l <= 127) return 1;
  if (l < 16383) return 2;
  if (l < 2097151) return 3;
  if (l < 268435455) return 4;
  return 5;
}

/** Size of one listpack entry: encoding header, data and back length. */
export function lpEntry(s: string): LpEntrySize {
  let kind: string;
  let encoding: number;
  let data: number;
  const v = s.length <= 20 ? parseI64(s) : null;
  if (v !== null) {
    if (v >= 0n && v <= 127n) [kind, encoding, data] = ["7-bit uint", 1, 0];
    else if (v >= -4096n && v <= 4095n) [kind, encoding, data] = ["13-bit int", 1, 1];
    else if (v >= -32768n && v <= 32767n) [kind, encoding, data] = ["16-bit int", 1, 2];
    else if (v >= -8388608n && v <= 8388607n) [kind, encoding, data] = ["24-bit int", 1, 3];
    else if (v >= -2147483648n && v <= 2147483647n) [kind, encoding, data] = ["32-bit int", 1, 4];
    else [kind, encoding, data] = ["64-bit int", 1, 8];
  } else if (s.length < 64) [kind, encoding, data] = ["6-bit str", 1, s.length];
  else if (s.length < 4096) [kind, encoding, data] = ["12-bit str", 2, s.length];
  else [kind, encoding, data] = ["32-bit str", 5, s.length];
  const backlen = backlenBytes(encoding + data);
  return { kind, encoding, data, backlen, total: encoding + data + backlen };
}

export const LP_HDR = 6;
export const LP_EOF = 1;

export function lpBytes(items: string[]): number {
  let n = LP_HDR + LP_EOF;
  for (const i of items) n += lpEntry(i).total;
  return n;
}

/* ------------------------------------------------------------------ intset */

export function intsetWidth(v: bigint): 2 | 4 | 8 {
  if (v < -2147483648n || v > 2147483647n) return 8;
  if (v < -32768n || v > 32767n) return 4;
  return 2;
}

export const DICT_STRUCT = 56;
export const DICT_ENTRY_NO_VALUE = 16;
export const QUICKLIST_NODE = 40;
export const QUICKLIST_STRUCT = 48;

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 2 : 1)} KB`;
  return `${(n / 1048576).toFixed(2)} MB`;
}
