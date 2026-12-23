/**
 * The Redis 8.8+ array (src/sparsearray.c, src/t_array.c): a directory of slices, each covering
 * slice_size indexes and held either sparse (sorted offsets and values, capacity 4 growing to kmax)
 * or dense (a power-of-two window of pointers). arSet promotes a sparse slice that would pass
 * array-sparse-kmax; arDel demotes a dense slice that drops to array-sparse-kmin when that saves
 * a quarter. Sizes are the requested sizes from arDenseAllocSize and arSparseAllocSize, rounded to
 * jemalloc classes, for a 64-bit build.
 */
import { MiniRedis } from "@/engine/redis";
import { kvobjBase, lpBytes, lpEntry, QUICKLIST_NODE, QUICKLIST_STRUCT, sizeClass } from "@/engine/sizes";

export type Slice =
  | { enc: "sparse"; cap: number; offs: number[]; vals: string[] }
  | { enc: "dense"; offset: number; win: number; maxIdx: number; items: (string | null)[]; count: number };
export interface Arr {
  sliceSize: number;
  kmax: number;
  kmin: number;
  slices: Map<number, Slice>;
  count: number;
  dirAlloc: number;
  superdir: { cap: number; blocks: Set<number> } | null;
  highest: number;
  insertIdx: number | null;
}

export const HEADER = 80; // sizeof(redisArray)
const SLICE = 32; // sizeof(arSlice)
const BLOCK_SLOTS = 2048; // AR_SUPER_BLOCK_SLOTS
const MIN_WIN = 8; // AR_SLICE_MIN_ALLOC
const pow2 = (n: number) => { let p = 1; while (p < n) p *= 2; return p; };
export const denseBytes = (win: number) => SLICE + 8 * win;
export const sparseBytes = (cap: number) => { const o = cap * 2; return SLICE + o + ((8 - (o % 8)) % 8) + cap * 8; };

export const arNew = (sliceSize = 4096, kmax = 10, kmin = 5): Arr => ({ sliceSize, kmax, kmin, slices: new Map(), count: 0, dirAlloc: 0, superdir: null, highest: 0, insertIdx: null });
export const arClone = (a: Arr): Arr => ({
  ...a,
  slices: new Map([...a.slices].map(([k, s]) => [k, s.enc === "sparse" ? { ...s, offs: [...s.offs], vals: [...s.vals] } : { ...s, items: [...s.items] }])),
  superdir: a.superdir && { cap: a.superdir.cap, blocks: new Set(a.superdir.blocks) },
});
const scount = (s: Slice) => (s.enc === "sparse" ? s.offs.length : s.count);

function dirGrow(a: Arr, sid: number) {
  if (!a.superdir && sid >= BLOCK_SLOTS) a.superdir = { cap: 4, blocks: new Set(a.dirAlloc > 0 ? [0] : []) };
  if (a.superdir) return void (a.dirAlloc = 0);
  if (sid < a.dirAlloc) return;
  let n = a.dirAlloc || 1;
  while (n <= sid) n *= 2;
  a.dirAlloc = n;
}
function putSlice(a: Arr, sid: number, s: Slice | null) {
  if (s) a.slices.set(sid, s);
  else a.slices.delete(sid);
  if (!a.superdir) return;
  const block = Math.floor(sid / BLOCK_SLOTS);
  const used = [...a.slices.keys()].some((k) => Math.floor(k / BLOCK_SLOTS) === block);
  if (used && !a.superdir.blocks.has(block)) {
    if (a.superdir.blocks.size >= a.superdir.cap) a.superdir.cap *= 2;
    a.superdir.blocks.add(block);
  } else if (!used) a.superdir.blocks.delete(block);
}
function denseNew(rel: number, size: number): Slice {
  const offset = rel + MIN_WIN > size ? size - MIN_WIN : rel;
  return { enc: "dense", offset, win: MIN_WIN, maxIdx: 0, items: Array(MIN_WIN).fill(null), count: 0 };
}
/** arSliceDenseGrowRight and arSliceDenseGrowLeft. */
function growIfNeeded(s: Slice & { enc: "dense" }, rel: number, size: number): Slice & { enc: "dense" } {
  let win: number;
  let offset: number;
  if (rel >= s.offset + s.win) {
    win = s.win;
    while (rel >= s.offset + win && win < size) win *= 2;
    offset = s.offset;
    if (win >= size) [win, offset] = [size, 0];
    else if (offset + win > size) offset = size - win;
  } else if (rel < s.offset) {
    const end = s.offset + s.win;
    win = Math.min(size, Math.max(MIN_WIN, pow2(end - rel)));
    offset = win === size ? 0 : Math.max(0, end - win);
  } else return s;
  const items: (string | null)[] = Array(win).fill(null);
  s.items.forEach((v, i) => (items[s.offset - offset + i] = v));
  return { ...s, offset, win, items };
}
function promote(s: Slice & { enc: "sparse" }, size: number): Slice & { enc: "dense" } {
  const lo = s.offs[0];
  const hi = s.offs[s.offs.length - 1];
  let win = Math.max(MIN_WIN, pow2(hi - lo + 1));
  let offset = lo;
  if (win >= size) [win, offset] = [size, 0];
  else if (offset + win > size) offset = size - win;
  const items: (string | null)[] = Array(win).fill(null);
  s.offs.forEach((o, i) => (items[o - offset] = s.vals[i]));
  return { enc: "dense", offset, win, maxIdx: hi, items, count: s.offs.length };
}

/** ARSET key idx value, one element. Mutates a. Returns what happened to the slice, for the log. */
export function arSet(a: Arr, idx: number, v: string): string {
  const sid = Math.floor(idx / a.sliceSize);
  const rel = idx % a.sliceSize;
  dirGrow(a, sid);
  let what = "";
  const existing = a.slices.get(sid);
  let s: Slice = existing ?? (a.kmax > 0 ? { enc: "sparse", cap: Math.min(a.kmax, 4), offs: [], vals: [] } : denseNew(rel, a.sliceSize));
  if (!existing) what = `Redis created slice ${sid} in the ${s.enc} form.`;
  if (s.enc === "sparse") {
    const sp = s;
    let pos = 0;
    while (pos < sp.offs.length && sp.offs[pos] < rel) pos++;
    if (sp.offs[pos] === rel) sp.vals[pos] = v;
    else if (sp.offs.length >= a.kmax) {
      const d = promote(sp, a.sliceSize);
      what = `Slice ${sid} has more than ${a.kmax} values now. So Redis changed it to the dense form, with ${d.win} places.`;
      s = d;
    } else {
      if (sp.offs.length >= sp.cap) sp.cap = Math.min(sp.cap * 2, a.kmax);
      sp.offs.splice(pos, 0, rel);
      sp.vals.splice(pos, 0, v);
      a.count++;
    }
  }
  if (s.enc === "dense") {
    const before = s.win;
    const d = growIfNeeded(s, rel, a.sliceSize);
    if (d.win !== before && !what) what = `Slice ${sid} needed more room. It has ${d.win} places now, and had ${before} before.`;
    if (d.items[rel - d.offset] === null) {
      d.count++;
      a.count++;
    }
    d.items[rel - d.offset] = v;
    d.maxIdx = Math.max(d.maxIdx, rel);
    s = d;
  }
  putSlice(a, sid, s);
  if (sid > a.highest || a.count === 1) a.highest = sid;
  return what;
}

/** ARDEL key idx. Mutates a. */
export function arDel(a: Arr, idx: number): string | null {
  const sid = Math.floor(idx / a.sliceSize);
  const rel = idx % a.sliceSize;
  let s: Slice | undefined = a.slices.get(sid);
  if (!s) return null;
  let what = "";
  if (s.enc === "dense") {
    const p = rel - s.offset;
    if (p < 0 || p >= s.win || s.items[p] === null) return null;
    s.items[p] = null;
    s.count--;
    a.count--;
    if (s.count && rel >= s.maxIdx) s.maxIdx = s.offset + s.items.findLastIndex((x) => x !== null);
    // arDenseMaybeDemote
    if (s.count && a.kmax > 0 && s.count <= a.kmin && s.win !== MIN_WIN && s.win >= 4 * a.kmin && denseBytes(s.win) >= (sparseBytes(a.kmin) * 5) / 4) {
      const d = s;
      const offs = d.items.flatMap((x, i) => (x === null ? [] : [d.offset + i]));
      s = { enc: "sparse", cap: a.kmin, offs, vals: offs.map((o) => d.items[o - d.offset] as string) };
      what = `Slice ${sid} has only ${offs.length} values left. Redis changed it back to the sparse form.`;
    }
  } else {
    const p = s.offs.indexOf(rel);
    if (p < 0) return null;
    s.offs.splice(p, 1);
    s.vals.splice(p, 1);
    a.count--;
  }
  if (scount(s) === 0) {
    putSlice(a, sid, null);
    what = `Slice ${sid} is empty, so Redis freed its memory.`;
    if (a.count && sid >= a.highest) a.highest = Math.max(0, ...[...a.slices.keys()]);
    if (!a.superdir && a.count && a.highest < Math.floor((a.dirAlloc * 9) / 10)) {
      let n = 1;
      while (n <= a.highest) n *= 2;
      if (n < a.dirAlloc) a.dirAlloc = n;
    }
  } else putSlice(a, sid, s);
  if (!a.count) Object.assign(a, { dirAlloc: 0, superdir: null, highest: 0 });
  return what;
}

export const arCount = (a: Arr) => a.count;
export const arGet = (a: Arr, idx: number): string | null => {
  const s = a.slices.get(Math.floor(idx / a.sliceSize));
  const rel = idx % a.sliceSize;
  if (!s) return null;
  if (s.enc === "dense") return rel >= s.offset && rel < s.offset + s.win ? s.items[rel - s.offset] : null;
  const p = s.offs.indexOf(rel);
  return p < 0 ? null : s.vals[p];
};
export function arLen(a: Arr): number {
  if (!a.count) return 0;
  const s = a.slices.get(a.highest) as Slice;
  return a.highest * a.sliceSize + (s.enc === "dense" ? s.maxIdx : s.offs[s.offs.length - 1]) + 1;
}

/** ARRING key size value: write at the next cursor, wrapping at size. Fixed size only (no resize rework). */
export function arRing(a: Arr, size: number, v: string): number {
  const next = a.insertIdx === null ? 0 : a.insertIdx + 1;
  const at = next >= size ? next % size : next;
  arSet(a, at, v);
  a.insertIdx = at;
  return at;
}
/** ARLASTITEMS key n: walk back from the cursor, oldest first in the reply. */
export function arLastItems(a: Arr, n: number, size: number): string[] {
  const out: string[] = [];
  let i = a.insertIdx ?? -1;
  for (let k = 0; k < Math.min(n, size) && i >= 0; k++) {
    const v = arGet(a, i);
    if (v === null) break;
    out.unshift(v);
    i = i === 0 ? size - 1 : i - 1;
  }
  return out;
}

/** arEncode: integers that fit 62 bits and strings up to 7 bytes live inside the 8-byte slot. */
export function valueBytes(v: string): number {
  if (/^-?(0|[1-9]\d{0,17})$/.test(v)) return 0;
  const len = new TextEncoder().encode(v).length;
  return len <= 7 ? 0 : sizeClass((len <= 32767 ? 2 : 8) + len);
}

export interface ArMemory { header: number; directory: number; slices: number; strings: number; total: number; dense: number; sparse: number }
export function arMemory(a: Arr): ArMemory {
  const directory = a.superdir ? sizeClass(a.superdir.cap * 24) + a.superdir.blocks.size * sizeClass(BLOCK_SLOTS * 8) : a.dirAlloc ? sizeClass(a.dirAlloc * 8) : 0;
  let slices = 0;
  let strings = 0;
  let dense = 0;
  for (const s of a.slices.values()) {
    slices += sizeClass(s.enc === "dense" ? denseBytes(s.win) : sparseBytes(s.cap));
    if (s.enc === "dense") dense++;
    for (const v of s.enc === "dense" ? s.items : s.vals) if (v !== null) strings += valueBytes(v);
  }
  const header = sizeClass(HEADER);
  return { header, directory, slices, strings, total: header + directory + slices + strings, dense, sparse: a.slices.size - dense };
}

/** Every element in index order. */
export const arEntries = (a: Arr): [number, string][] =>
  [...a.slices.entries()]
    .sort(([x], [y]) => x - y)
    .flatMap(([sid, s]) => (s.enc === "sparse" ? s.offs.map((o, i): [number, string] => [sid * a.sliceSize + o, s.vals[i]]) : s.items.flatMap((v, i): [number, string][] => (v === null ? [] : [[sid * a.sliceSize + s.offset + i, v]]))));

/** The same elements as a hash of index to value, measured with the simulator's own accounting. */
export function hashMemory(pairs: [number, string][], key: string): number {
  if (!pairs.length) return 0;
  const r = new MiniRedis({ now: () => 0 });
  for (let i = 0; i < pairs.length; i += 500) r.call(["HSET", key, ...pairs.slice(i, i + 500).flatMap(([k, v]) => [String(k), v])]);
  const kv = r.lookup(key, "peek");
  return kv ? r.keyMemory(kv) : 0;
}

/** The same elements as a list, which has no holes: every gap needs a placeholder, here an empty string. */
export function listMemory(pairs: [number, string][], key: string): number {
  if (!pairs.length) return 0;
  const len = pairs[pairs.length - 1][0] + 1;
  const base = sizeClass(kvobjBase(key.length, false));
  const gap = lpEntry("").total;
  let nodes = 0;
  let total = 0;
  let cur = lpBytes([]);
  let p = 0;
  for (let i = 0; i < len; i++) {
    const v = pairs[p]?.[0] === i ? pairs[p++][1] : "";
    const e = v === "" ? gap : lpEntry(v).total;
    if (cur + e > 8192 && cur > lpBytes([])) {
      total += sizeClass(cur);
      nodes++;
      cur = lpBytes([]);
    }
    cur += e;
  }
  if (!nodes) return base + sizeClass(cur);
  return base + sizeClass(QUICKLIST_STRUCT) + (nodes + 1) * sizeClass(QUICKLIST_NODE) + total + sizeClass(cur);
}
