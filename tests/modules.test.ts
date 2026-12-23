import { describe, expect, it } from "vitest";
import { makeRng } from "@/engine/util";
import { build, insert, newGraph, randomLevel, samplePoints, search } from "@/sims/hnsw";
import { jsonExec, parsePath, type Json } from "@/sims/jsondoc";
import { bloomAdd, bloomExists, bloomFormula, bloomNew, cmsDims, cmsIncr, cmsNew, cmsQuery, cuckooAdd, cuckooDel, cuckooExists, cuckooNew, murmur2, murmur64A, topkAdd, topkList, topkNew, trueCounts, zipfStream } from "@/sims/sketch";
import { arCount, arDel, arLastItems, arLen, arMemory, arNew, arRing, arSet, hashMemory, listMemory, arEntries } from "@/sims/sparsearray";
import { newSeries, reading, tsAdd, tsBitsFor, valBitsFor, visible, type Series } from "@/sims/timeseries";

const enc = (s: string) => new TextEncoder().encode(s);
const run = (doc: Json | undefined, line: string[]) => jsonExec(doc, line);

describe("hashes match RedisBloom's C code", () => {
  // Reference values printed by deps/murmur2/MurmurHash2.c compiled with gcc.
  it("MurmurHash2 and MurmurHash64A", () => {
    expect(murmur2(enc("user:1"), 0)).toBe(981097505);
    expect(murmur2(enc("item:42"), 1919)).toBe(914557419);
    expect(murmur2(enc("hello world!"), 0)).toBe(1685739664);
    expect(murmur64A(enc("user:1"), 0xc6a4a7935bd1e995n)).toBe(6707178516445912364n);
    expect(murmur64A(enc("hello world!"), 0n)).toBe(7267412988528765265n);
    expect(murmur64A(enc(""), 0xc6a4a7935bd1e995n)).toBe(1923352212695860590n);
  });
});

describe("bloom filter", () => {
  it("sizes like bloom_init with NOROUND and halves the error for a scaling filter", () => {
    const s = bloomNew(100, 0.01, false).layers[0];
    expect([s.bits, s.hashes, s.error]).toEqual([1152, 8, 0.005]);
    const n = bloomNew(100, 0.01, true).layers[0];
    expect([n.bits, n.hashes]).toEqual([960, 7]);
    const big = bloomNew(10000, 0.001, true).layers[0];
    expect([big.bits / 8, big.hashes]).toEqual([17976, 10]);
  });
  it("never forgets, refuses when full, and stacks layers when scaling", () => {
    const f = bloomNew(100, 0.01, true);
    let added = 0;
    for (let i = 0; i < 100; i++) added += bloomAdd(f, `user:${i}`) === 1 ? 1 : 0;
    for (let i = 0; i < 100; i++) expect(bloomExists(f, `user:${i}`)).toBe(true);
    let full = false;
    for (let i = 100; i < 200 && !full; i++) full = bloomAdd(f, `user:${i}`) === -2;
    expect(added).toBeGreaterThan(97);
    expect(full).toBe(true);
    const s = bloomNew(100, 0.01, false);
    for (let i = 0; i < 350; i++) bloomAdd(s, `user:${i}`);
    expect(s.layers.map((l) => l.entries)).toEqual([100, 200, 400]);
    expect(s.layers[1].error).toBeCloseTo(0.0025);
  });
  it("measures false positives close to the formula", () => {
    const f = bloomNew(500, 0.05, true);
    for (let i = 0; i < 500; i++) bloomAdd(f, `user:${i}`);
    const fp = Array.from({ length: 4000 }, (_, i) => bloomExists(f, `probe:${i}`)).filter(Boolean).length / 4000;
    expect(bloomFormula(f)).toBeGreaterThan(0.03);
    expect(Math.abs(fp - bloomFormula(f))).toBeLessThan(0.02);
  });
});

describe("cuckoo filter", () => {
  it("rounds buckets to a power of two, deletes, and grows when kicks fail", () => {
    const c = cuckooNew(100, 2);
    expect(c.numBuckets).toBe(64);
    cuckooAdd(c, "a");
    expect(cuckooExists(c, "a")).toBe(true);
    expect(cuckooDel(c, "a")).toBe(true);
    expect(cuckooExists(c, "a")).toBe(false);
    for (let i = 0; i < 160; i++) cuckooAdd(c, `user:${i}`);
    expect(c.filters.length).toBeGreaterThan(1);
    for (let i = 0; i < 160; i++) expect(cuckooExists(c, `user:${i}`)).toBe(true);
    expect(c.items).toBe(160);
    const tiny = cuckooNew(4, 1);
    const codes = Array.from({ length: 400 }, (_, i) => cuckooAdd(tiny, `x:${i}`));
    expect(tiny.filters.length).toBe(32);
    expect(codes.at(-1)).toBe(-2);
  });
});

describe("count-min and top-k", () => {
  it("sizes like CMS.INITBYPROB and never underestimates", () => {
    expect(cmsDims(0.001, 0.002)).toEqual({ width: 2000, depth: 9 });
    const events = zipfStream(5000, 300, makeRng(1));
    const c = cmsNew(50, 4);
    for (const e of events) cmsIncr(c, e);
    for (const [item, t] of trueCounts(events)) expect(cmsQuery(c, item)).toBeGreaterThanOrEqual(t);
  });
  it("finds the heavy hitters and never overcounts", () => {
    const events = zipfStream(5000, 300, makeRng(2));
    const t = topkNew(5, 16, 7, 0.9);
    const rng = makeRng(3);
    for (const e of events) topkAdd(t, e, rng);
    const truth = trueCounts(events);
    const list = topkList(t);
    expect(list[0].item).toBe("item:1");
    for (const x of list) expect(x.count).toBeLessThanOrEqual(truth.get(x.item) ?? 0);
  });
});

describe("sparse array", () => {
  it("promotes on the eleventh element and sizes the window by span", () => {
    const a = arNew();
    for (let i = 0; i <= 3600; i += 400) arSet(a, i, "x");
    expect(a.slices.get(0)?.enc).toBe("sparse");
    arSet(a, 4000, "x");
    const d = a.slices.get(0);
    expect(d?.enc === "dense" && d.win).toBe(4096);
    const b = arNew();
    for (let i = 0; i <= 10; i++) arSet(b, i, String(i));
    const w = b.slices.get(0);
    expect(w?.enc === "dense" && w.win).toBe(16);
    for (let i = 0; i < 6; i++) arDel(b, i);
    expect(b.slices.get(0)?.enc).toBe("dense");
  });
  it("demotes a wide window when it empties, and frees empty slices", () => {
    const a = arNew();
    for (let i = 0; i < 40; i++) arSet(a, i, String(i));
    for (let i = 0; i < 35; i++) arDel(a, i);
    expect(a.slices.get(0)?.enc).toBe("sparse");
    for (let i = 35; i < 40; i++) arDel(a, i);
    expect([a.slices.size, arMemory(a).total]).toEqual([0, 80]);
  });
  it("keeps ARLEN and ARCOUNT apart and switches to a superdir past slice 2047", () => {
    const a = arNew();
    arSet(a, 0, "a");
    arSet(a, 1_000_000, "b");
    expect([arLen(a), arCount(a)]).toEqual([1_000_001, 2]);
    expect(a.superdir).toBeNull();
    arSet(a, 4096 * 2048, "c");
    expect(a.superdir?.blocks.size).toBe(2);
  });
  it("stores integers and short strings inside the slot", () => {
    const a = arNew();
    arSet(a, 0, "123456");
    arSet(a, 1, "seven77");
    expect(arMemory(a).strings).toBe(0);
    arSet(a, 2, "eight888");
    expect(arMemory(a).strings).toBe(16);
  });
  it("needs placeholders in a list but not in an array or a hash", () => {
    const a = arNew();
    for (let i = 0; i < 10; i++) arSet(a, i * 100_000, String(i));
    const pairs = arEntries(a);
    expect(listMemory(pairs, "k")).toBeGreaterThan(1_000_000);
    expect(hashMemory(pairs, "k")).toBeLessThan(arMemory(a).total);
  });
  it("wraps a ring and reads the last items in order", () => {
    const a = arNew();
    for (let i = 0; i < 7; i++) arRing(a, 5, `t${i}`);
    expect([a.insertIdx, arCount(a)]).toEqual([1, 5]);
    expect(arLastItems(a, 3, 5)).toEqual(["t4", "t5", "t6"]);
  });
});

describe("JSON paths and commands", () => {
  it("follows the examples of the docs", () => {
    const doc = { a: "b", b: [{ a: 2 }, { a: 5 }, { a: "c" }] };
    expect(run(doc, ["JSON.NUMINCRBY", "doc", "$..a", "2"]).reply).toBe('"[null,4,7,null]"');
    const d = run({ a: 1, nested: { a: 2, b: 3 } }, ["JSON.DEL", "doc", "$..a"]);
    expect([d.reply, JSON.stringify(d.doc)]).toEqual(["(integer) 2", '{"nested":{"b":3}}']);
    expect(run(1, ["JSON.SET", "doc", "$.x.y", "2"]).reply).toBe("(nil)");
    expect(run({ a: 2 }, ["JSON.SET", "doc", "$.b", "8"]).doc).toEqual({ a: 2, b: 8 });
    expect(run({ a: 1 }, ["JSON.DEL", "doc", "$.a"]).doc).toBeUndefined();
    expect(run(undefined, ["JSON.SET", "doc", "$.a", "1"]).reply).toContain("must be created at the root");
    expect(run({ c: ["x"] }, ["JSON.ARRAPPEND", "doc", "$.c", '"y"', '"z"']).reply).toBe("1) (integer) 3");
    expect(parsePath("$['a b'][0].*")).toHaveLength(3);
    expect(typeof parsePath("$[?(@.a>1)]")).toBe("string");
  });
  it("counts the bytes of each way to make the change", () => {
    const doc = { visits: 41, cart: { items: ["pen"], total: 12.5 } };
    const r = run(doc, ["JSON.NUMINCRBY", "u", "$.visits", "1"]);
    const [json, string, hash] = r.costs ?? [];
    // *4, $14 JSON.NUMINCRBY, $1 u, $8 $.visits, $1 1 = 4 + 21 + 7 + 14 + 7; the reply $4 [42] is 10.
    expect(json.wire).toBe(53 + 10);
    expect(string.changed).toBe(JSON.stringify(r.doc).length);
    expect(hash.commands).toEqual(["HINCRBY u visits 1"]);
    const f = run(doc, ["JSON.NUMINCRBY", "u", "$.cart.total", "0.5"]).costs?.[2];
    expect(f?.commands[0]).toBe("HINCRBYFLOAT u cart.total 0.5");
    // Propagated as HSETEX u KEEPTTL FIELDS 1 cart.total 13
    expect(f?.logged).toBe(4 + 12 + 7 + 13 + 12 + 7 + 17 + 8);
    const arr = run(doc, ["JSON.ARRAPPEND", "u", "$.cart.items", '"ink"']).costs?.[2];
    expect(arr?.commands[0]).toBe("HGET u cart.items");
  });
});

describe("HNSW", () => {
  it("draws levels with p = 0.25 and keeps links within M and 2M, both ways", () => {
    const rng = makeRng(5);
    const levels = Array.from({ length: 20000 }, () => randomLevel(rng));
    expect(levels.filter((l) => l >= 1).length / 20000).toBeCloseTo(0.25, 1);
    const g = build(samplePoints(300, makeRng(7)), 4, 32, "noquant", makeRng(11));
    for (const n of g.nodes)
      n.links.forEach((ls, l) => {
        expect(ls.length).toBeLessThanOrEqual(l === 0 ? 8 : 4);
        for (const x of ls) expect(g.nodes[x].links[l]).toContain(n.id);
      });
  });
  it("trades work for recall and is exact when ef covers everything", () => {
    const g = build(samplePoints(300, makeRng(7)), 4, 8, "noquant", makeRng(11));
    const qs = samplePoints(40, makeRng(9));
    const avg = (ef: number) => qs.map((q) => search(g, q, 5, ef)).reduce((s, r) => [s[0] + r.recall / 40, s[1] + r.evals / 40], [0, 0]);
    const [lowR, lowE] = avg(5);
    const [highR, highE] = avg(80);
    expect(highR).toBeGreaterThanOrEqual(lowR);
    expect(highE).toBeGreaterThan(lowE);
    expect(lowE).toBeLessThan(300);
    expect(avg(300)[0]).toBeCloseTo(1, 9);
  });
  it("loses neighbourhoods with BIN in two dimensions", () => {
    const pts = samplePoints(300, makeRng(7));
    const qs = samplePoints(30, makeRng(9));
    const recall = (q: "q8" | "bin") => {
      const g = build(pts, 8, 32, q, makeRng(11));
      return qs.reduce((s, p) => s + search(g, p, 5, 20).recall, 0) / qs.length;
    };
    expect(recall("q8")).toBeGreaterThan(0.9);
    expect(recall("bin")).toBeLessThan(0.5);
  });
  it("starts with the first point as entry", () => {
    const g = newGraph();
    insert(g, [0, 0], makeRng(1));
    expect([g.entry, search(g, [1, 1], 3, 3).results]).toEqual([0, [0]]);
  });
});

describe("time series compression", () => {
  it("uses the bucket sizes of appendInteger and appendFloat", () => {
    expect([0, 5, -16, 16, 1000, -1025, 16383, 100000, 2 ** 40].map(tsBitsFor)).toEqual([1, 7, 7, 11, 15, 20, 20, 38, 70]);
    expect(valBitsFor(21.5, 21.5, 32, 32).bits).toBe(1);
    const first = valBitsFor(22, 21.5, 32, 32);
    expect(first.bits).toBe(2 + 5 + 6 + (64 - first.lead - first.trail));
  });
  it("costs 212 bits for 99 steady samples after the first", () => {
    let s = newSeries();
    for (let i = 0; i < 100; i++) s = tsAdd(s, ...reading(i, "regular", "steady")).series;
    expect(s.chunks[0].bits).toBe(212);
  });
  it("frees whole chunks for retention and compacts closed buckets", () => {
    let s: Series = { ...newSeries(128, 20000), rule: { agg: "count", bucket: 10000, open: null } };
    for (let i = 0; i < 60; i++) s = tsAdd(s, ...reading(i, "regular", "noisy")).series;
    expect(s.dropped).toBeGreaterThan(0);
    expect(visible(s).length).toBeLessThan(s.total);
    expect(s.dest.slice(0, 2)).toEqual([[1_000_000, 10], [1_010_000, 10]]);
  });
  it("applies the duplicate policy", () => {
    let s = tsAdd(newSeries(), 1000, 5).series;
    expect(tsAdd(s, 1000, 7).error).toContain("BLOCK");
    s = { ...s, duplicate: "sum" };
    expect(tsAdd(s, 1000, 7).series.last).toEqual([1000, 12]);
  });
});

