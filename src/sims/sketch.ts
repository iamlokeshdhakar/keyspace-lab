/**
 * Probabilistic structures as RedisBloom builds them (the module bundled with Redis 8):
 * - Bloom: MurmurHash64A twice, bit i at (a + i*b) mod bits, bits = capacity * -ln(err) / ln(2)^2
 *   rounded up to 64-bit words, ceil(ln(2) * bits per entry) hashes (deps/bloom/bloom.c). A scaling
 *   filter builds its first layer for half the error and adds layers of twice the size (src/sb.c).
 * - Cuckoo: 8-bit fingerprints (hash % 255 + 1), alternate bucket i ^ (fp * 0x5bd1e995),
 *   bucket count rounded up to a power of two, kick-outs with roll-back (src/cuckoo.c).
 * - Count-min: width x depth counters, row i uses MurmurHash2 with seed i (src/cms.c).
 * - Top-k: HeavyKeeper buckets with decay^count, plus a min-heap of k items (src/topk.c).
 */
const M64 = (1n << 64n) - 1n;
const bytes = (s: string) => new TextEncoder().encode(s);

export function murmur2(key: Uint8Array, seed: number): number {
  const m = 0x5bd1e995;
  let h = (seed ^ key.length) >>> 0;
  let i = 0;
  for (; i + 4 <= key.length; i += 4) {
    let k = key[i] | (key[i + 1] << 8) | (key[i + 2] << 16) | (key[i + 3] << 24);
    k = Math.imul(k, m);
    k ^= k >>> 24;
    k = Math.imul(k, m);
    h = Math.imul(h, m) ^ k;
  }
  const r = key.length - i;
  if (r === 3) h ^= key[i + 2] << 16;
  if (r >= 2) h ^= key[i + 1] << 8;
  if (r >= 1) h = Math.imul(h ^ key[i], m);
  h ^= h >>> 13;
  h = Math.imul(h, m);
  h ^= h >>> 15;
  return h >>> 0;
}

export function murmur64A(key: Uint8Array, seed: bigint): bigint {
  const m = 0xc6a4a7935bd1e995n;
  let h = (seed ^ ((BigInt(key.length) * m) & M64)) & M64;
  const blocks = Math.floor(key.length / 8);
  for (let b = 0; b < blocks; b++) {
    let k = 0n;
    for (let j = 7; j >= 0; j--) k = (k << 8n) | BigInt(key[b * 8 + j]);
    k = (k * m) & M64;
    k ^= k >> 47n;
    k = (k * m) & M64;
    h = ((h ^ k) * m) & M64;
  }
  const tail = key.length & 7;
  if (tail) {
    for (let j = tail - 1; j >= 0; j--) h ^= BigInt(key[blocks * 8 + j]) << BigInt(8 * j);
    h = (h * m) & M64;
  }
  h ^= h >> 47n;
  h = (h * m) & M64;
  return h ^ (h >> 47n);
}

/* ---------------- Bloom ---------------- */
export interface BloomLayer { entries: number; error: number; bits: number; hashes: number; size: number; data: Uint8Array }
export interface Bloom { layers: BloomLayer[]; nonscaling: boolean; growth: number; full: boolean }

export function bloomLayer(entries: number, error: number): BloomLayer {
  const bpe = -Math.log(error) / (Math.LN2 * Math.LN2);
  const raw = Math.max(1, Math.floor(entries * bpe));
  const bytesN = raw % 64 ? (Math.floor(raw / 64) + 1) * 8 : raw / 8;
  return { entries, error, bits: bytesN * 8, hashes: Math.ceil(0.693147180559945 * bpe), size: 0, data: new Uint8Array(bytesN) };
}
/** BF.RESERVE key error capacity [NONSCALING]. */
export const bloomNew = (capacity: number, error: number, nonscaling: boolean, growth = 2): Bloom => ({
  layers: [bloomLayer(capacity, nonscaling ? error : error * 0.5)],
  nonscaling,
  growth,
  full: false,
});
export function bloomHash(item: string): [bigint, bigint] {
  const b = bytes(item);
  const a = murmur64A(b, 0xc6a4a7935bd1e995n);
  return [a, murmur64A(b, a)];
}
export const bloomPositions = (l: BloomLayer, [a, b]: [bigint, bigint]) => Array.from({ length: l.hashes }, (_, i) => Number(((a + BigInt(i) * b) & M64) % BigInt(l.bits)));
const bit = (l: BloomLayer, x: number) => (l.data[x >> 3] >> (x & 7)) & 1;
export const bloomExists = (f: Bloom, item: string) => {
  const h = bloomHash(item);
  return f.layers.some((l) => bloomPositions(l, h).every((x) => bit(l, x)));
};
/** BF.ADD. Mutates f. 1: added. 0: every bit was already set, perhaps by other items. -2: a full NONSCALING filter. */
export function bloomAdd(f: Bloom, item: string): 0 | 1 | -2 {
  const h = bloomHash(item);
  if (f.layers.some((l) => bloomPositions(l, h).every((x) => bit(l, x)))) return 0;
  let cur = f.layers[f.layers.length - 1];
  if (cur.size >= cur.entries) {
    if (f.nonscaling) return ((f.full = true), -2);
    cur = bloomLayer(cur.entries * f.growth, cur.error * 0.5);
    f.layers.push(cur);
  }
  for (const x of bloomPositions(cur, h)) cur.data[x >> 3] |= 1 << (x & 7);
  cur.size++;
  return 1;
}
export const setBits = (l: BloomLayer) => l.data.reduce((n, b) => n + popcount(b), 0);
const popcount = (b: number) => { let n = 0; for (; b; b &= b - 1) n++; return n; };
/** (1 - e^(-kn/m))^k per layer; a query is positive if any layer says so. */
export const bloomFormula = (f: Bloom) => 1 - f.layers.reduce((p, l) => p * (1 - (1 - Math.exp((-l.hashes * l.size) / l.bits)) ** l.hashes), 1);

/* ---------------- Cuckoo ---------------- */
export interface Cuckoo { bucketSize: number; numBuckets: number; maxIterations: number; filters: Uint8Array[]; items: number }
const nextPow2 = (n: number) => { let p = 1; while (p < n) p *= 2; return p; };
/** CF.RESERVE key capacity BUCKETSIZE b MAXITERATIONS 20 EXPANSION 1. */
export const cuckooNew = (capacity: number, bucketSize = 2, maxIterations = 20): Cuckoo => {
  const numBuckets = Math.max(1, nextPow2(Math.floor(capacity / bucketSize)));
  return { bucketSize, numBuckets, maxIterations, filters: [new Uint8Array(numBuckets * bucketSize)], items: 0 };
};
export function cuckooParams(item: string): { fp: number; h1: bigint; h2: bigint } {
  const h = murmur64A(bytes(item), 0n);
  const fp = Number(h % 255n) + 1;
  return { fp, h1: h, h2: alt(fp, h) };
}
const alt = (fp: number, i: bigint) => (i ^ (BigInt(fp) * 0x5bd1e995n)) & M64;
export const bucketsOf = (c: Cuckoo, item: string) => {
  const p = cuckooParams(item);
  return [Number(p.h1 % BigInt(c.numBuckets)), Number(p.h2 % BigInt(c.numBuckets))];
};
const slots = (c: Cuckoo, f: Uint8Array, b: number) => f.subarray(b * c.bucketSize, (b + 1) * c.bucketSize);
export function cuckooExists(c: Cuckoo, item: string): boolean {
  const { fp } = cuckooParams(item);
  const [b1, b2] = bucketsOf(c, item);
  return c.filters.some((f) => slots(c, f, b1).includes(fp) || slots(c, f, b2).includes(fp));
}
/**
 * CF.ADD. Mutates c. Returns how many fingerprints were kicked to make room, -1 if the last filter filled and a
 * new one was added, or -2 ("Maximum expansions reached") once cf-max-expansions (32) filters exist.
 */
export function cuckooAdd(c: Cuckoo, item: string, maxExpansions = 32): number {
  if (c.filters.length >= maxExpansions) return -2;
  const { fp } = cuckooParams(item);
  const [b1, b2] = bucketsOf(c, item);
  for (let i = c.filters.length - 1; i >= 0; i--) {
    for (const b of [b1, b2]) {
      const s = slots(c, c.filters[i], b);
      const free = s.indexOf(0);
      if (free >= 0) return ((s[free] = fp), c.items++, 0);
    }
  }
  const f = c.filters[c.filters.length - 1];
  let cur = fp;
  let ii = b1;
  let victim = 0;
  for (let n = 1; n <= c.maxIterations; n++) {
    const s = slots(c, f, ii);
    [s[victim], cur] = [cur, s[victim]];
    ii = Number(alt(cur, BigInt(ii)) % BigInt(c.numBuckets));
    const t = slots(c, f, ii);
    const free = t.indexOf(0);
    if (free >= 0) return ((t[free] = cur), c.items++, n);
    victim = (victim + 1) % c.bucketSize;
  }
  // Undo the swaps in reverse, then grow by one filter of the same size (EXPANSION 1) and try again.
  for (let n = 0; n < c.maxIterations; n++) {
    victim = (victim + c.bucketSize - 1) % c.bucketSize;
    ii = Number(alt(cur, BigInt(ii)) % BigInt(c.numBuckets));
    const s = slots(c, f, ii);
    [s[victim], cur] = [cur, s[victim]];
  }
  c.filters.push(new Uint8Array(c.numBuckets * c.bucketSize));
  cuckooAdd(c, item);
  return -1;
}
/** CF.DEL removes one matching fingerprint, whoever put it there. */
export function cuckooDel(c: Cuckoo, item: string): boolean {
  const { fp } = cuckooParams(item);
  for (let i = c.filters.length - 1; i >= 0; i--)
    for (const b of bucketsOf(c, item)) {
      const s = slots(c, c.filters[i], b);
      const at = s.indexOf(fp);
      if (at >= 0) return ((s[at] = 0), c.items--, true);
    }
  return false;
}
/** A query compares 2 buckets of b slots in every filter; each stored fingerprint matches with chance 1/255. */
export const cuckooFormula = (c: Cuckoo) => {
  const load = c.items / (c.filters.length * c.numBuckets * c.bucketSize);
  return 1 - (1 - 1 / 255) ** (2 * c.bucketSize * load * c.filters.length);
};

/* ---------------- Streams of events, count-min and top-k ---------------- */
/** n events over `distinct` items with Zipf-like weights 1/rank^s. Item 1 is the most frequent. */
export function zipfStream(n: number, distinct: number, rng: () => number, s = 1.1): string[] {
  const w = Array.from({ length: distinct }, (_, i) => 1 / (i + 1) ** s);
  const total = w.reduce((a, b) => a + b, 0);
  const cdf: number[] = [];
  w.reduce((acc, x, i) => (cdf[i] = acc + x / total), 0);
  return Array.from({ length: n }, () => {
    const r = rng();
    let lo = 0;
    let hi = distinct - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cdf[mid] < r) lo = mid + 1;
      else hi = mid;
    }
    return `item:${lo + 1}`;
  });
}
export const trueCounts = (events: string[]) => events.reduce((m, e) => m.set(e, (m.get(e) ?? 0) + 1), new Map<string, number>());

export interface Cms { width: number; depth: number; cells: Uint32Array; total: number }
export const cmsNew = (width: number, depth: number): Cms => ({ width, depth, cells: new Uint32Array(width * depth), total: 0 });
export const cmsCells = (c: Cms, item: string) => Array.from({ length: c.depth }, (_, i) => i * c.width + (murmur2(bytes(item), i) % c.width));
export function cmsIncr(c: Cms, item: string, by = 1) {
  for (const x of cmsCells(c, item)) c.cells[x] += by;
  c.total += by;
}
export const cmsQuery = (c: Cms, item: string) => Math.min(...cmsCells(c, item).map((x) => c.cells[x]));
/** CMS.INITBYPROB: width = ceil(2 / error), depth = ceil(log10(p) / log10(0.5)). */
export const cmsDims = (error: number, p: number) => ({ width: Math.ceil(2 / error), depth: Math.ceil(Math.log10(p) / Math.log10(0.5)) });

export interface TopK { k: number; width: number; depth: number; decay: number; fp: Uint32Array; count: Uint32Array; heap: { item: string | null; count: number }[] }
export const topkNew = (k: number, width = 8, depth = 7, decay = 0.9): TopK => ({
  k, width, depth, decay, fp: new Uint32Array(width * depth), count: new Uint32Array(width * depth), heap: Array.from({ length: k }, () => ({ item: null, count: 0 })),
});
function heapifyDown(h: TopK["heap"], i: number) {
  for (;;) {
    const l = 2 * i + 1;
    const r = l + 1;
    let m = i;
    if (l < h.length && h[l].count < h[m].count) m = l;
    if (r < h.length && h[r].count < h[m].count) m = r;
    if (m === i) return;
    [h[i], h[m]] = [h[m], h[i]];
    i = m;
  }
}
/** TOPK.ADD. Mutates t. Returns the item pushed out of the top k, if any. */
export function topkAdd(t: TopK, item: string, rng: () => number): string | null {
  const b = bytes(item);
  const fp = murmur2(b, 1919);
  let max = 0;
  for (let i = 0; i < t.depth; i++) {
    const x = i * t.width + (murmur2(b, i) % t.width);
    if (t.count[x] === 0 || (t.fp[x] !== fp && rng() < t.decay ** t.count[x] && --t.count[x] === 0)) {
      t.fp[x] = fp;
      t.count[x] = 1;
    } else if (t.fp[x] === fp) t.count[x]++;
    if (t.fp[x] === fp) max = Math.max(max, t.count[x]);
  }
  if (max < t.heap[0].count) return null;
  const at = t.heap.findIndex((e) => e.item === item);
  if (at >= 0) return ((t.heap[at].count = max), heapifyDown(t.heap, at), null);
  const out = t.heap[0].item;
  t.heap[0] = { item, count: max };
  heapifyDown(t.heap, 0);
  return out;
}
export const topkList = (t: TopK) => t.heap.filter((e) => e.item !== null).sort((a, b) => b.count - a.count) as { item: string; count: number }[];
