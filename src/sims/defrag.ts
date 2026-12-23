/**
 * Active defragmentation on one size class. The move decision is jemalloc's get_defrag_hint
 * (deps/jemalloc, iget_defrag_hint): move a block out of its slab only if that slab isn't the one
 * new allocations go to, has a free slot, and is no fuller than the average of the non-full
 * slabs plus 12.5%. The effort maths is computeDefragCycles and computeDelayMs in defrag.c.
 */
import { makeRng } from "@/engine/util";

export const REGS = 8;

export interface DefragState {
  /** Each slab holds REGS slots: a block id or null. null slabs were returned to the system. */
  slabs: ((number | null)[] | null)[];
  /** Where new allocations go (jemalloc's slabcur). */
  cur: number;
  /** Live block ids in the order the keyspace scan visits them. */
  order: number[];
  cursor: number;
  hits: number;
  misses: number;
  released: number;
  last: string;
}

export function initDefrag(slabCount = 12, keep = 0.35, seed = 7): DefragState {
  const rng = makeRng(seed);
  const slabs: (number | null)[][] = Array.from({ length: slabCount }, (_, s) => Array.from({ length: REGS }, (_, r): number | null => s * REGS + r));
  // Random deletions leave survivors scattered over every slab.
  for (const slab of slabs) for (let r = 0; r < REGS; r++) if (rng() > keep) slab[r] = null;
  slabs.forEach((slab, i) => {
    if (!slab.some((x) => x !== null)) slab[0] = i * REGS;
  });
  const live = slabs.flat().filter((x): x is number => x !== null);
  // The scan walks keys in hash-table order, which has nothing to do with addresses.
  const order = live.map((id) => ({ id, k: rng() })).sort((a, b) => a.k - b.k).map((x) => x.id);
  const st: DefragState = { slabs, cur: 0, order, cursor: 0, hits: 0, misses: 0, released: 0, last: "" };
  return { ...st, cur: pickCur(st.slabs) };
}

const used = (slab: (number | null)[]) => slab.filter((x) => x !== null).length;

/** jemalloc takes the lowest non-full slab for new allocations, or a fresh one. */
function pickCur(slabs: ((number | null)[] | null)[]): number {
  const i = slabs.findIndex((s) => s !== null && used(s) < REGS);
  return i;
}

export function stats(s: DefragState) {
  const held = s.slabs.filter((x) => x !== null) as (number | null)[][];
  const live = held.reduce((n, x) => n + used(x), 0);
  const free = held.length * REGS - live;
  return { held: held.length, live, free, fragPct: live ? (free / live) * 100 : 0 };
}

/** The hint for the block in slab i, with the average taken as jemalloc does. */
export function hint(s: DefragState, i: number): { move: boolean; why: string } {
  const slab = s.slabs[i];
  if (!slab) return { move: false, why: "gone" };
  if (i === s.cur) return { move: false, why: `Page ${i + 1} is the page where new blocks go. So the block would come back to the same page. It stays` };
  const n = used(slab);
  if (n === REGS) return { move: false, why: `Page ${i + 1} is full. A full page has no gaps, so the block stays` };
  let nonfull = 0;
  let regs = 0;
  s.slabs.forEach((x, j) => {
    if (x && j !== s.cur && used(x) < REGS) {
      nonfull++;
      regs += used(x);
    }
  });
  const move = n * nonfull <= regs + regs / 8;
  const avg = regs / nonfull;
  return { move, why: `Page ${i + 1} has ${n} of ${REGS} blocks. ${n <= avg ? "That is not more" : move ? "That is only a little more" : "That is clearly more"} than the average of the pages with gaps (${avg.toFixed(1)}). So ${move ? "it is worth emptying, and the block moves" : "it is not worth emptying, and the block stays"}` };
}

/** Visit the next block of the scan. */
export function step(s: DefragState): DefragState {
  if (s.cursor >= s.order.length) return { ...s, last: "Every block was checked once." };
  const id = s.order[s.cursor];
  const at = s.slabs.findIndex((x) => x?.includes(id));
  const h = hint(s, at);
  if (!h.move) return { ...s, cursor: s.cursor + 1, misses: s.misses + 1, last: `${h.why}.` };
  const slabs = s.slabs.map((x) => (x ? x.slice() : null));
  let cur = s.cur;
  if (cur === -1 || !slabs[cur] || used(slabs[cur]!) === REGS) cur = pickCur(slabs);
  if (cur === -1) {
    // Every slab is full: the allocator takes a fresh one from the system.
    cur = slabs.indexOf(null) === -1 ? slabs.length : slabs.indexOf(null);
    slabs[cur] = Array.from({ length: REGS }, () => null);
  }
  const target = slabs[cur]!;
  target[target.indexOf(null)] = id;
  const src = slabs[at]!;
  src[src.indexOf(id)] = null;
  let released = s.released;
  let note = "";
  if (used(src) === 0) {
    slabs[at] = null;
    released++;
    note = ` Page ${at + 1} is empty now and goes back to the operating system.`;
  }
  if (used(target) === REGS) cur = pickCur(slabs);
  return { ...s, slabs, cur, cursor: s.cursor + 1, hits: s.hits + 1, released, last: `${h.why}. Redis copied it to page ${slabs.indexOf(target) + 1}.${note}` };
}

export function runAll(s: DefragState): DefragState {
  let x = s;
  while (x.cursor < x.order.length) x = step(x);
  return x;
}

export interface DefragConfig {
  ignoreMb: number;
  lower: number;
  upper: number;
  cycleMin: number;
  cycleMax: number;
}
export const DEFRAG_DEFAULTS: DefragConfig = { ignoreMb: 100, lower: 10, upper: 100, cycleMin: 1, cycleMax: 25 };
export const DEFRAG_CYCLE_US = 500;

/** computeDefragCycles for a server that isn't defragmenting yet, then the timer arithmetic. */
export function defragEffort(fragPct: number, fragMb: number, c: DefragConfig = DEFRAG_DEFAULTS): { starts: boolean; reason: string; cpu: number; delayMs: number } {
  if (fragPct < c.lower) return { starts: false, reason: `The gaps are ${fragPct}% of the data, and the setting asks for at least ${c.lower}%.`, cpu: 0, delayMs: 0 };
  if (fragMb < c.ignoreMb) return { starts: false, reason: `The gaps have only ${fragMb} MB, and the setting active-defrag-ignore-bytes asks for at least ${c.ignoreMb} MB.`, cpu: 0, delayMs: 0 };
  let cpu = c.upper <= c.lower ? c.cycleMax : Math.trunc(c.cycleMin + ((fragPct - c.lower) * (c.cycleMax - c.cycleMin)) / (c.upper - c.lower));
  cpu = Math.min(c.cycleMax, Math.max(c.cycleMin, cpu));
  const total = Math.trunc((DEFRAG_CYCLE_US * 100) / cpu);
  const delayMs = Math.trunc((total - DEFRAG_CYCLE_US) / 1000);
  return { starts: true, reason: "", cpu, delayMs };
}
