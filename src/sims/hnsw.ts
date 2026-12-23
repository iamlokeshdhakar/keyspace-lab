/**
 * A small HNSW graph built the way modules/vector-sets/hnsw.c builds one: levels drawn with
 * p = 0.25 (random_level), greedy ef = 1 descent through the upper layers, a search_layer with
 * ef candidates on each layer of the new node, select_neighbors with its diversity check and
 * bidirectional links (M per upper layer, 2M on layer 0), replacing a neighbour's worst link when
 * it is full. A query descends the same way and searches layer 0 with ef = max(EF, COUNT) (VSIM).
 * Points are 2D and the distance is Euclidean so the picture means something; Redis normalises
 * vectors and uses 1 - cosine. Q8 and BIN quantise each vector as quantize_to_q8 and
 * quantize_to_bin do.
 */
export type Quant = "noquant" | "q8" | "bin";
export type Vec = [number, number];
export interface HNode { id: number; p: Vec; q: Vec; level: number; links: number[][] }
export interface Graph { M: number; efC: number; quant: Quant; nodes: HNode[]; entry: number; maxLevel: number }

export const MAX_LEVEL = 16;
export function randomLevel(rng: () => number): number {
  let l = 0;
  while (rng() < 0.25 && l < MAX_LEVEL - 1) l++;
  return l;
}

/** The stored form of a vector: as is, int8 scaled by its largest component, or one sign bit per component. */
export function quantize(v: Vec, quant: Quant): Vec {
  if (quant === "noquant") return v;
  if (quant === "bin") return [v[0] > 0 ? 1 : 0, v[1] > 0 ? 1 : 0];
  const max = Math.max(Math.abs(v[0]), Math.abs(v[1]));
  if (max === 0) return [0, 0];
  return v.map((x) => (Math.round((x * 127) / max) * max) / 127) as Vec;
}
export function dist(a: Vec, b: Vec, quant: Quant): number {
  // vectors_distance_bin: differing bits * 2 / dim, so 0, 1 or 2 here.
  if (quant === "bin") return (((a[0] !== b[0] ? 1 : 0) + (a[1] !== b[1] ? 1 : 0)) * 2) / 2;
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

export const newGraph = (M = 4, efC = 16, quant: Quant = "noquant"): Graph => ({ M, efC, quant, nodes: [], entry: -1, maxLevel: 0 });

export interface LayerTrace { layer: number; ef: number; visited: number[]; best: number[] }
/** search_layer: best-first from ep, keeping the ef nearest found. Records every node whose distance was computed. */
export function searchLayer(g: Graph, q: Vec, ep: number, ef: number, layer: number): LayerTrace {
  const d = (id: number) => dist(q, g.nodes[id].q, g.quant);
  const seen = new Set([ep]);
  const visited = [ep];
  let cand: [number, number][] = [[ep, d(ep)]];
  let res: [number, number][] = [[ep, d(ep)]];
  while (cand.length) {
    cand.sort((a, b) => a[1] - b[1]);
    const [cur, cd] = cand.shift() as [number, number];
    const far = res[res.length - 1][1];
    if (res.length >= ef && cd > far) break;
    for (const n of g.nodes[cur].links[layer] ?? []) {
      if (seen.has(n)) continue;
      seen.add(n);
      visited.push(n);
      const nd = d(n);
      if (nd < res[res.length - 1][1] || res.length < ef) {
        cand.push([n, nd]);
        res = [...res, [n, nd] as [number, number]].sort((a, b) => a[1] - b[1]).slice(0, ef);
      }
    }
    cand = cand.slice(0, 256);
  }
  return { layer, ef, visited, best: res.map(([id]) => id) };
}

const links = (g: Graph, id: number, l: number) => g.nodes[id].links[l];
const maxLinks = (g: Graph, l: number) => (l === 0 ? g.M * 2 : g.M);
const worst = (g: Graph, id: number, l: number) => {
  const n = g.nodes[id];
  return links(g, id, l).reduce((w, x, i) => { const dx = dist(n.q, g.nodes[x].q, g.quant); return dx > w.d ? { i, d: dx } : w; }, { i: -1, d: -1 });
};

/** select_neighbors with aggressiveness 0 (diversity check, keep the dropped node above M/2) or 1. */
function selectNeighbors(g: Graph, cands: number[], node: number, l: number, aggressive: 0 | 1) {
  const me = g.nodes[node];
  for (const c of cands) {
    if (c === node) continue;
    const mine = links(g, node, l);
    if (mine.length >= maxLinks(g, l) || mine.length >= g.M) return;
    if (mine.includes(c)) continue;
    const dc = dist(me.q, g.nodes[c].q, g.quant);
    if (!aggressive && mine.some((x) => dist(g.nodes[c].q, g.nodes[x].q, g.quant) < dc)) continue;
    const theirs = links(g, c, l);
    if (theirs.length < maxLinks(g, l)) {
      theirs.push(node);
      mine.push(c);
      continue;
    }
    const w = worst(g, c, l);
    if (!aggressive && dc >= w.d) continue;
    const drop = theirs[w.i];
    if (links(g, drop, l).length <= (aggressive ? Math.floor(g.M / 4) : Math.floor(g.M / 2))) continue;
    g.nodes[drop].links[l] = links(g, drop, l).filter((x) => x !== c);
    theirs[w.i] = node;
    mine.push(c);
  }
}

/** VADD: insert one point. Mutates g. Returns the new node's level. */
export function insert(g: Graph, p: Vec, rng: () => number): number {
  const level = randomLevel(rng);
  const id = g.nodes.length;
  const q = quantize(p, g.quant);
  g.nodes.push({ id, p, q, level, links: Array.from({ length: level + 1 }, () => []) });
  if (g.entry < 0) return ((g.entry = id), (g.maxLevel = level), level);
  let ep = g.entry;
  for (let l = g.maxLevel; l > level; l--) ep = searchLayer(g, q, ep, 1, l).best[0];
  const queues: number[][] = [];
  for (let l = Math.min(level, g.maxLevel); l >= 0; l--) {
    queues[l] = searchLayer(g, q, ep, g.efC, l).best;
    ep = queues[l][0];
  }
  for (let l = Math.min(level, g.maxLevel); l >= 0; l--) {
    selectNeighbors(g, queues[l], id, l, 0);
    if (l === 0 && links(g, id, 0).length < g.M / 2) selectNeighbors(g, queues[l], id, l, 1);
  }
  if (level > g.maxLevel) {
    g.entry = id;
    g.maxLevel = level;
  }
  return level;
}

export interface SearchResult { layers: LayerTrace[]; results: number[]; evals: number; exact: number[]; recall: number }
/** VSIM key VALUES 2 x y COUNT k EF ef, with a brute-force answer to compare against. */
export function search(g: Graph, p: Vec, count: number, ef: number): SearchResult {
  const n = g.nodes.length;
  const exact = [...g.nodes].sort((a, b) => dist(p, a.p, "noquant") - dist(p, b.p, "noquant")).slice(0, count).map((x) => x.id);
  if (!n) return { layers: [], results: [], evals: 0, exact, recall: 1 };
  const q = quantize(p, g.quant);
  const layers: LayerTrace[] = [];
  let ep = g.entry;
  for (let l = g.maxLevel; l > 0; l--) {
    const t = searchLayer(g, q, ep, 1, l);
    layers.push(t);
    ep = t.best[0];
  }
  const bottom = searchLayer(g, q, ep, Math.min(n, Math.max(ef, count)), 0);
  layers.push(bottom);
  const results = bottom.best.slice(0, count);
  const evals = new Set(layers.flatMap((t) => t.visited)).size;
  const hit = results.filter((r) => exact.includes(r)).length;
  return { layers, results, evals, exact, recall: exact.length ? hit / exact.length : 1 };
}

/** n points in [-1, 1] squared, in a few loose clusters so that neighbourhoods exist. */
export function samplePoints(n: number, rng: () => number): Vec[] {
  const centres: Vec[] = Array.from({ length: 5 }, () => [rng() * 1.6 - 0.8, rng() * 1.6 - 0.8]);
  return Array.from({ length: n }, (_, i) => {
    const c = centres[i % centres.length];
    const r = Math.sqrt(-2 * Math.log(1 - rng())) * 0.18;
    const a = rng() * 2 * Math.PI;
    return [Math.max(-1, Math.min(1, c[0] + r * Math.cos(a))), Math.max(-1, Math.min(1, c[1] + r * Math.sin(a)))];
  });
}
export const build = (pts: Vec[], M: number, efC: number, quant: Quant, rng: () => number) => {
  const g = newGraph(M, efC, quant);
  for (const p of pts) insert(g, p, rng);
  return g;
};
