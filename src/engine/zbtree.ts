/**
 * The B+ tree from src/zset_btree.c (Redis 8.12), which holds every sorted set too big for a listpack.
 *
 * Followed closely: pages and their limits, where a page splits, when two join, the edge pages that
 * monotonic inserts fill, counts in inner pages, packed score widths and what each page asks the
 * allocator for. Simplified: the by-name index is a Map, its resize happens at once instead of one leaf
 * at a time, and deleted slots in it aren't counted, so `memory()` is close but not exact.
 */
import { sizeClass } from "./sizes";

export const LEAF_MAX = 96;
export const LEAF_BYTES = 4095;
export const LEAF_RESERVE = 128;
export const INNER_MAX = 32;
/** sizeof(zbtScoreLeaf) before its arrays, zbtScoreInner, and zbtreeSet on a 64-bit build. */
export const LEAF_HEADER = 56;
export const INNER_BYTES = 24 + INNER_MAX * 24;
export const SET_BYTES = 112;
const EXTERNAL_AT = 320;
const EXTERNAL_RECORD = 1 + 4 + 8 + 8;

export interface ZItem {
  ele: string;
  score: number;
}
export interface Leaf extends Enc {
  leaf: true;
  /** The small number the by-name index stores. It survives when the page is rebuilt. */
  id: number;
  parent: Inner | null;
  items: ZItem[];
  prev: Leaf | null;
  next: Leaf | null;
  /** What the allocator handed out, and how much of it the member records take, gaps included. */
  alloc: number;
  records: number;
  /** Left-edge pages keep their arrays reversed so that prepending is cheap. */
  reversed: boolean;
  movedOut: number;
}
export interface Inner {
  leaf: false;
  id: number;
  parent: Inner | null;
  kids: ZNode[];
  /** Members below each child, and the highest score below it. */
  counts: number[];
  maxes: number[];
}
export type ZNode = Leaf | Inner;

/** Scores in a leaf are bit-packed differences from one base, without the low zero bits they share. */
interface Enc {
  base: bigint;
  bits: number;
  shift: number;
}

const view = new DataView(new ArrayBuffer(8));
/** zbtScoreToOrdered: a double as an unsigned integer that sorts the same way. */
export function ordered(score: number): bigint {
  view.setFloat64(0, score);
  const b = view.getBigUint64(0);
  return b >> 63n ? b ^ 0xffffffffffffffffn : b ^ (1n << 63n);
}
const bitLength = (v: bigint) => (v === 0n ? 0 : v.toString(2).length);

/** zbtScoreEncoding: how many bits each score of a page needs. */
export function scoreEncoding(scores: number[], reversed = false): Enc {
  const all = scores.map(ordered);
  let [min, max, differing] = [all[0], all[0], 0n];
  for (const o of all) {
    differing |= o ^ all[0];
    if (o < min) min = o;
    if (o > max) max = o;
  }
  const base = reversed ? max : min;
  if (differing === 0n) return { base, bits: 0, shift: 0 };
  const shift = bitLength(differing & -differing) - 1;
  return { base, bits: bitLength((max - min) >> BigInt(shift)), shift };
}
const scoreBytes = (count: number, bits: number) => (bits === 0 ? 0 : (Math.ceil((count * bits) / 8) + 9) & ~1);
const recordBytes = (ele: string) => (ele.length >= EXTERNAL_AT ? EXTERNAL_RECORD : ele.length + (ele.length < 254 ? 1 : 3));
/** Header, packed scores, and a two-byte offset plus a one-byte hash tag per member. */
const arrays = (count: number, bits: number) => LEAF_HEADER + scoreBytes(count, bits) + 3 * count;
/** zbtScoreLeafRequestBytes: the smallest page that holds these members. */
export const leafRequest = (items: ZItem[]) => arrays(items.length, scoreEncoding(items.map((i) => i.score)).bits) + items.reduce((n, i) => n + recordBytes(i.ele), 0);

export const zcompare = (a: ZItem, b: ZItem) => (a.score !== b.score ? (a.score < b.score ? -1 : 1) : a.ele < b.ele ? -1 : a.ele > b.ele ? 1 : 0);
const lowerBound = <T,>(xs: T[], before: (x: T) => boolean) => {
  let lo = 0;
  let hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (before(xs[mid])) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

/** zbtIndexBucketsForElements: eight slots to a bucket, at most 7/8 full, a power of two. */
export function indexBuckets(elements: number): number {
  let n = 4;
  while (n < Math.ceil(Math.ceil((elements * 8) / 7) / 8)) n *= 2;
  return n;
}

export interface TreeOptions {
  /** Smaller pages make splits visible. Redis uses 96 members and 32 children. */
  leafMax?: number;
  innerMax?: number;
  /** Members the by-name index is sized for before the first insert (zbtreeReserve). */
  reserve?: number;
}

export class ZTree {
  root: ZNode | null = null;
  first: Leaf | null = null;
  last: Leaf | null = null;
  length = 0;
  readonly leafMax: number;
  readonly innerMax: number;
  onEvent: ((text: string) => void) | null = null;
  /** Pages rebuilt, split or joined by the last change, for the pictures. */
  touched: number[] = [];
  private index = new Map<string, Leaf>();
  private buckets: number;
  private byId: (Leaf | null)[] = [];
  private freeIds: number[] = [];
  private nextInner = 1;

  constructor(o: TreeOptions = {}) {
    this.leafMax = o.leafMax ?? LEAF_MAX;
    this.innerMax = o.innerMax ?? INNER_MAX;
    this.buckets = o.reserve ? indexBuckets(o.reserve) : 0;
  }

  /* ------------------------------------------------------------- reading */

  leafOf(ele: string): Leaf | undefined {
    return this.index.get(ele);
  }
  score(ele: string): number | undefined {
    return this.leafOf(ele)?.items.find((i) => i.ele === ele)?.score;
  }

  /** zbtreeRank: the index names the leaf, then whole left siblings are added on the way up. */
  rank(ele: string, path?: ZNode[], parts?: number[]): number {
    const leaf = this.leafOf(ele);
    if (!leaf) return -1;
    let rank = leaf.items.findIndex((i) => i.ele === ele);
    path?.push(leaf);
    parts?.push(rank);
    for (let n: ZNode = leaf; n.parent; n = n.parent) {
      const p: Inner = n.parent;
      const left = p.counts.slice(0, p.kids.indexOf(n)).reduce((a, b) => a + b, 0);
      path?.push(p);
      parts?.push(left);
      rank += left;
    }
    return rank;
  }

  /** zbtreeIteratorSeekRank: subtract the counts of the children that are skipped. */
  atRank(rank: number, path?: ZNode[]): { leaf: Leaf; pos: number } | null {
    if (rank < 0 || rank >= this.length || !this.root) return null;
    let n = this.root;
    path?.push(n);
    while (!n.leaf) {
      let i = 0;
      while (rank >= n.counts[i]) rank -= n.counts[i++];
      n = n.kids[i];
      path?.push(n);
    }
    return { leaf: n, pos: rank };
  }

  /** zbtreeIteratorSeekScore, forward: the first member with a score at or above the bound. */
  seekScore(min: number, exclusive = false, path?: ZNode[]): { leaf: Leaf; pos: number } | null {
    if (!this.root) return null;
    let n = this.root;
    path?.push(n);
    while (!n.leaf) {
      let i = 0;
      while (i + 1 < n.kids.length && (exclusive ? n.maxes[i] <= min : n.maxes[i] < min)) i++;
      n = n.kids[i];
      path?.push(n);
    }
    const pos = lowerBound(n.items, (x) => (exclusive ? x.score <= min : x.score < min));
    if (pos < n.items.length) return { leaf: n, pos };
    if (n.next) path?.push(n.next);
    return n.next ? { leaf: n.next, pos: 0 } : null;
  }

  /** Follows the links between leaves, `count` members at most. */
  walk(from: { leaf: Leaf; pos: number } | null, count: number, path?: ZNode[]): ZItem[] {
    const out: ZItem[] = [];
    for (let l = from?.leaf ?? null, pos = from?.pos ?? 0; l && out.length < count; l = l.next, pos = 0) {
      if (path && path[path.length - 1] !== l) path.push(l);
      out.push(...l.items.slice(pos, pos + count - out.length));
    }
    return out;
  }

  toArray(): ZItem[] {
    return this.leaves().flatMap((l) => l.items);
  }
  leaves(): Leaf[] {
    const out: Leaf[] = [];
    for (let l = this.first; l; l = l.next) out.push(l);
    return out;
  }
  /** Top level first. */
  levels(): ZNode[][] {
    const out: ZNode[][] = [];
    for (let row: ZNode[] = this.root ? [this.root] : []; row.length; row = row.flatMap((n) => (n.leaf ? [] : n.kids))) out.push(row);
    return out;
  }

  /** Allocations, grouped. Exact for a set that has only grown, close for one that has shrunk. */
  memory(): { label: string; requested: number; allocated: number; n: number }[] {
    const leaves = this.leaves();
    const inner = this.levels().flat().length - leaves.length;
    const long = leaves.flatMap((l) => l.items).filter((i) => i.ele.length >= EXTERNAL_AT);
    let ids = 16;
    while (ids < this.byId.length) ids *= 2;
    const one = (label: string, bytes: number, n = 1) => ({ label, requested: bytes * n, allocated: sizeClass(bytes) * n, n });
    return [
      one("B+ tree header", SET_BYTES),
      { label: "Score leaf", requested: leaves.reduce((n, l) => n + arrays(l.items.length, l.bits) + l.records, 0), allocated: leaves.reduce((n, l) => n + l.alloc, 0), n: leaves.length },
      ...(inner ? [one("Inner page", INNER_BYTES, inner)] : []),
      one("Member index", Math.max(4, this.buckets) * 32),
      one("Leaf numbers", ids * 8),
      ...(long.length ? [{ label: "Long member", requested: long.reduce((n, i) => n + i.ele.length, 0), allocated: long.reduce((n, i) => n + sizeClass(i.ele.length), 0), n: long.length }] : []),
    ];
  }
  bytes(): number {
    return this.memory().reduce((n, p) => n + p.allocated, 0);
  }

  /* ------------------------------------------------------------- writing */

  insert(score: number, ele: string): Leaf {
    this.touched = [];
    if (this.buckets === 0) this.buckets = indexBuckets(1);
    else if ((this.length + 1) * 8 > this.buckets * 8 * 7) this.resize(this.length + 1);
    const leaf = this.place({ score, ele });
    this.length++;
    this.index.set(ele, leaf);
    return leaf;
  }

  delete(ele: string): boolean {
    const leaf = this.leafOf(ele);
    if (!leaf) return false;
    this.touched = [];
    this.index.delete(ele);
    this.take(leaf, leaf.items.findIndex((i) => i.ele === ele), true);
    this.length--;
    if (this.length === 0) this.buckets = 0;
    else if (this.buckets > 4 && this.length <= this.buckets) this.resize(this.length);
    return true;
  }

  /** zbtreeUpdateScore */
  update(ele: string, score: number): "in-place" | "same-leaf" | "moved" {
    const leaf = this.leafOf(ele) as Leaf;
    const pos = leaf.items.findIndex((i) => i.ele === ele);
    this.touched = [];
    const it = { ele, score };
    const left = pos ? leaf.items[pos - 1] : leaf.prev?.items[leaf.prev.items.length - 1];
    const right = leaf.items[pos + 1] ?? leaf.next?.items[0];
    if ((!left || zcompare(left, it) < 0) && (!right || zcompare(it, right) < 0) && this.packs(leaf, score)) {
      leaf.items[pos] = it;
      this.refresh(leaf);
      this.touched = [leaf.id];
      return "in-place";
    }
    // A move leaves its record's bytes behind, and pages that lost a quarter of theirs are looked at again.
    if (leaf.items.length > 1) leaf.movedOut += Math.max(1, Math.floor(((recordBytes(ele) + 3) * LEAF_MAX) / LEAF_BYTES));
    this.take(leaf, pos, false);
    const to = this.place(it);
    this.index.set(ele, to);
    const old = this.byId[leaf.id];
    if (old && old.movedOut >= this.leafMax / 4) this.settle(old);
    return to.id === leaf.id ? "same-leaf" : "moved";
  }

  private resize(elements: number): void {
    const n = indexBuckets(elements + Math.min(this.byId.length, elements));
    if (n === this.buckets) return;
    this.buckets = n;
    this.onEvent?.(`Redis rebuilt the index of names with ${n} buckets, each with room for eight names. A real server does this step by step, one block (leaf) at a time.`);
  }

  private register(l: Leaf): Leaf {
    this.byId[l.id] = l;
    for (const i of l.items) if (this.index.has(i.ele)) this.index.set(i.ele, l);
    this.touched.push(l.id);
    return l;
  }

  /** zbtScoreLeafBuild: spare room for a page that may grow, a full page at an edge. */
  private build(items: ZItem[], id: number | null, edge = false): Leaf {
    const enc = scoreEncoding(items.map((i) => i.score));
    const need = leafRequest(items);
    const ask = edge ? LEAF_BYTES : items.length < this.leafMax ? Math.min(LEAF_BYTES, need + LEAF_RESERVE) : need;
    return this.register({
      ...enc,
      leaf: true,
      id: id ?? this.freeIds.pop() ?? this.byId.length,
      parent: null,
      items,
      prev: null,
      next: null,
      alloc: sizeClass(ask),
      records: items.reduce((n, i) => n + recordBytes(i.ele), 0),
      reversed: false,
      movedOut: 0,
    });
  }

  private packs(l: Leaf, score: number): boolean {
    const o = ordered(score);
    const delta = l.reversed ? l.base - o : o - l.base;
    if (delta < 0n || delta & ((1n << BigInt(l.shift)) - 1n)) return false;
    return bitLength(delta >> BigInt(l.shift)) <= l.bits;
  }

  /** zbtScoreInsertAt */
  private place(it: ZItem): Leaf {
    if (!this.root) {
      const l = this.build([it], null);
      this.root = this.first = this.last = l;
      return l;
    }
    let n = this.root;
    while (!n.leaf) {
      const p: Inner = n;
      const i = p.kids.findIndex((k, j) => it.score < p.maxes[j] || (it.score === p.maxes[j] && zcompare(it, lastItem(k)) <= 0));
      n = p.kids[i === -1 ? p.kids.length - 1 : i];
    }
    const l = n;
    const pos = lowerBound(l.items, (x) => zcompare(x, it) < 0);
    const atLeft = pos === 0 && l === this.first;
    const atRight = pos === l.items.length && l === this.last;
    const full = l.items.length >= this.leafMax;
    if (full && (atLeft || atRight)) return this.edge(l, it, atLeft);

    const items = [...l.items.slice(0, pos), it, ...l.items.slice(pos)];
    const cap = Math.min(l.alloc, LEAF_BYTES);
    const rec = recordBytes(it.ele);
    if (!full) {
      const enc = this.packs(l, it.score) && arrays(items.length, l.bits) + l.records + rec <= cap ? l : scoreEncoding(items.map((i) => i.score), l.reversed);
      if (arrays(items.length, enc.bits) + l.records + rec <= cap) {
        Object.assign(l, { items, records: l.records + rec, base: enc.base, bits: enc.bits, shift: enc.shift });
        this.refresh(l);
        this.touched.push(l.id);
        return l;
      }
    }
    if (leafRequest(items) > LEAF_BYTES && (atLeft || atRight)) return this.edge(l, it, atLeft);
    if (!full && leafRequest(items) <= LEAF_BYTES) return this.replace(l, this.build(items, l.id));

    const cut = chooseSplit(items);
    const a = this.replace(l, this.build(items.slice(0, cut), l.id));
    const b = this.build(items.slice(cut), null);
    b.prev = a;
    b.next = a.next;
    if (b.next) b.next.prev = b;
    else this.last = b;
    a.next = b;
    this.onEvent?.(`Block (leaf) ${a.id} was full, so Redis split it in two. ${cut} members stayed and ${items.length - cut} moved to the new block ${b.id}. The index of names had to change only for the members that moved.`);
    this.sibling(a, b, 1);
    return pos < cut ? a : b;
  }

  /** zbtScoreInsertEdgeLeaf: inserts in order leave full pages behind instead of half-full ones. */
  private edge(old: Leaf, it: ZItem, left: boolean): Leaf {
    if (old.alloc >= LEAF_BYTES) old = this.replace(old, this.build(old.items, old.id));
    const l = this.build([it], null, true);
    l.reversed = left;
    if (left) {
      l.next = old;
      old.prev = this.first = l;
    } else {
      l.prev = old;
      old.next = this.last = l;
    }
    this.onEvent?.(`The ${left ? "first" : "last"} block (leaf) was full, and the new member belongs ${left ? "before" : "after"} it. So Redis left that block full and started block ${l.id} next to it.`);
    this.sibling(old, l, left ? 0 : 1);
    return l;
  }

  private replace(old: Leaf, l: Leaf): Leaf {
    l.parent = old.parent;
    l.prev = old.prev;
    l.next = old.next;
    if (l.prev) l.prev.next = l;
    else this.first = l;
    if (l.next) l.next.prev = l;
    else this.last = l;
    if (l.parent) l.parent.kids[l.parent.kids.indexOf(old)] = l;
    else this.root = l;
    this.refresh(l);
    return l;
  }

  /** zbtScoreInsertSibling and zbtScoreSplitInner */
  private sibling(old: ZNode, node: ZNode, after: 0 | 1): void {
    const p = old.parent;
    if (!p) {
      this.root = this.inner(after ? [old, node] : [node, old]);
      this.onEvent?.("The top block of the tree (the root) was split, so Redis added a new one above it. The tree now has one more level.");
      return;
    }
    p.kids.splice(p.kids.indexOf(old) + after, 0, node);
    if (p.kids.length <= this.innerMax) {
      node.parent = p;
      this.refresh(node);
      this.refresh(old);
      return;
    }
    const cut = Math.floor(p.kids.length / 2);
    const right = this.inner(p.kids.splice(cut));
    this.fill(p);
    this.refresh(p);
    this.onEvent?.(`A block higher in the tree now had more than ${this.innerMax} blocks below it, so Redis split it too.`);
    this.sibling(p, right, 1);
  }
  private inner(kids: ZNode[]): Inner {
    const n: Inner = { leaf: false, id: this.nextInner++, parent: null, kids, counts: [], maxes: [] };
    this.fill(n);
    return n;
  }
  private fill(n: Inner): void {
    for (const k of n.kids) k.parent = n;
    n.counts = n.kids.map(size);
    n.maxes = n.kids.map((k) => lastItem(k).score);
  }
  /** Counts and maximums on the way to the root. */
  private refresh(n: ZNode): void {
    for (let p = n.parent; p; p = p.parent) this.fill(p);
  }

  /** zbtScoreDeleteAt. `join` is false while a score change is about to insert the member again. */
  private take(l: Leaf, pos: number, join: boolean): void {
    if (l.items.length === 1) return this.drop(l);
    const edge = (pos === 0 && l === this.first) || (pos + 1 === l.items.length && l === this.last);
    if (join && pos === 0 && l === this.first && !l.reversed) {
      l.reversed = true;
      l.base = scoreEncoding(l.items.map((i) => i.score), true).base;
    }
    if (join) l.records -= recordBytes(l.items[pos].ele);
    l.items = l.items.filter((_, i) => i !== pos);
    this.refresh(l);
    this.touched.push(l.id);
    const n = l.items.length;
    if (!join || n > Math.floor(this.leafMax / 2)) return;
    if (edge ? n & (n - 1) : this.merge(l, this.leafMax, LEAF_BYTES)) return;
    this.compact(l);
  }
  /** Deleting never shrinks a page. One that is mostly empty is rebuilt at its real size. */
  private compact(l: Leaf): void {
    const live = arrays(l.items.length, l.bits) + l.items.reduce((n, i) => n + recordBytes(i.ele), 0);
    if (l.alloc >= 2 * live + LEAF_RESERVE) this.replace(l, this.build(l.items, l.id));
  }
  /** zbtScoreMovedOut: joins only when a quarter of the page stays free, so the next moves don't split it again. */
  private settle(l: Leaf): void {
    l.movedOut = 0;
    if (!this.merge(l, Math.floor((this.leafMax * 3) / 4), Math.floor((LEAF_BYTES * 3) / 4))) this.compact(l);
  }

  private merge(l: Leaf, maxCount: number, maxBytes: number): boolean {
    return (l.prev !== null && this.join(l.prev, l, maxCount, maxBytes)) || (l.next !== null && this.join(l, l.next, maxCount, maxBytes));
  }
  /** zbtScoreMergePair: the page with more members keeps its number. */
  private join(a: Leaf, b: Leaf, maxCount: number, maxBytes: number): boolean {
    const items = [...a.items, ...b.items];
    if (items.length > maxCount || leafRequest(items) > maxBytes) return false;
    const [kept, gone] = b.items.length > a.items.length ? [b, a] : [a, b];
    this.replace(kept, this.build(items, kept.id));
    this.drop(gone);
    this.onEvent?.(`The members of blocks (leaves) ${a.id} and ${b.id} fit into one block, so Redis joined them as block ${kept.id}.`);
    return true;
  }

  private drop(l: Leaf): void {
    if (l.prev) l.prev.next = l.next;
    else this.first = l.next;
    if (l.next) l.next.prev = l.prev;
    else this.last = l.prev;
    this.byId[l.id] = null;
    this.freeIds.push(l.id);
    this.detach(l);
  }
  /** zbtScoreDetachNode: empty inner pages go, and a root with one child is replaced by it. */
  private detach(n: ZNode): void {
    const p = n.parent;
    if (!p) {
      this.root = null;
      return;
    }
    p.kids = p.kids.filter((k) => k !== n);
    if (p.kids.length === 0) this.detach(p);
    else if (!p.parent && p.kids.length === 1) {
      this.root = p.kids[0];
      this.root.parent = null;
      this.onEvent?.("The top block of the tree (the root) had only one block left below it. So Redis removed the top block, and the tree has one level less.");
    } else {
      this.fill(p);
      this.refresh(p);
    }
  }
}

export const size = (n: ZNode): number => (n.leaf ? n.items.length : n.counts.reduce((a, b) => a + b, 0));
export function lastItem(n: ZNode): ZItem {
  while (!n.leaf) n = n.kids[n.kids.length - 1];
  return n.items[n.items.length - 1];
}

/** zbtScoreChooseSplit: halves the bytes, not the count, and both halves must fit a page. */
function chooseSplit(items: ZItem[]): number {
  const cost = items.map((i) => recordBytes(i.ele) + 11);
  const total = cost.reduce((a, b) => a + b, 0);
  let sum = 0;
  let cut = items.length >> 1;
  for (let i = 1; i < items.length; i++) {
    sum += cost[i - 1];
    if (sum * 2 >= total) {
      cut = i;
      break;
    }
  }
  if (leafRequest(items.slice(0, cut)) <= LEAF_BYTES && leafRequest(items.slice(cut)) <= LEAF_BYTES) return cut;
  let best = cut;
  let least = Infinity;
  for (let i = 1; i < items.length; i++) {
    const worst = Math.max(leafRequest(items.slice(0, i)), leafRequest(items.slice(i)));
    if (worst <= LEAF_BYTES && worst < least) [best, least] = [i, worst];
  }
  return best;
}
