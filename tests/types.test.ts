import { describe, expect, it } from "vitest";
import { bitopByte } from "@/engine/ext/bits";
import { areas, boxOf, decode, distance, scoreOf, scoresOf, stepsFor, type Shape } from "@/engine/ext/geohash";
import { DENSE_SIZE, estimate, murmur64, patLen, registers } from "@/engine/ext/hll";
import { bytesOf } from "@/engine/ext/kit";
import { idText, nodeBytes, raxNodes, streamParts, type StreamVal } from "@/engine/ext/stream-model";
import { MiniRedis } from "@/engine/redis";
import { formatReply } from "@/engine/reply";
import { lpBytes } from "@/engine/sizes";
import { makeRng } from "@/engine/util";
import { look, PLACES, scoreBits } from "@/sims/geolab";
import { hllReducer, initHll, estimateOf, trueCount, unionSize } from "@/sims/hlllab";
import { CASES, measure } from "@/sims/models";

const boot = (lines: string[] = [], config = {}) => {
  const clock = { t: 5_000 };
  const r = new MiniRedis({ now: () => clock.t, config });
  const run = (l: string) => formatReply(r.exec(l).reply);
  lines.forEach(run);
  const stream = (k: string) => r.db.get(k)?.value as StreamVal;
  return { r, clock, run, stream };
};

describe("bitmap commands", () => {
  it("numbers bits from the left and grows by whole bytes", () => {
    const { run } = boot();
    expect(run("SETBIT b 7 1")).toBe("(integer) 0");
    expect(run("GET b")).toBe('"\\x01"');
    expect(run("SETBIT b 7 1")).toBe("(integer) 1");
    run("SETBIT b 100 1");
    expect(run("STRLEN b")).toBe("(integer) 13");
    expect(run("GETBIT b 9999999")).toBe("(integer) 0");
    expect(run("BITCOUNT b")).toBe("(integer) 2");
    expect(run("BITCOUNT b 0 7 BIT")).toBe("(integer) 1");
    expect(run("SETBIT b 4294967296 1")).toMatch(/bit offset is not an integer/);
    expect(run("SETBIT b 4294967295 1")).toMatch(/LAB .*536,870,912 bytes/);
  });
  it("finds the first zero beyond a string of ones, unless an end is given", () => {
    const { run } = boot(['SET k "\\xff"']);
    expect(run("BITPOS k 0")).toBe("(integer) 8");
    expect(run("BITPOS k 0 0 -1")).toBe("(integer) -1");
  });
  it("combines days with all eight operations", () => {
    // The bytes of the example in the BITOP documentation.
    const abc = [0b11011000, 0b00011001, 0b01101100];
    const want = { AND: 0x08, OR: 0xfd, XOR: 0xd8 ^ 0x19 ^ 0x6c, DIFF: 0x80, DIFF1: 0x25, ANDOR: 0x58, ONE: 0xa5 } as const;
    for (const [op, v] of Object.entries(want)) expect(bitopByte(op as keyof typeof want, abc), op).toBe(v);
    expect(bitopByte("NOT", [abc[0]])).toBe(0x27);
    const { run } = boot(["SETBIT a 0 1"]);
    expect(run("BITOP DIFF r a")).toMatch(/at least two source keys/);
    expect(run("BITOP NOT r a a")).toMatch(/single source key/);
  });
  it("wraps, saturates and refuses in BITFIELD", () => {
    const { run } = boot(["BITFIELD c SET u8 #1 250"]);
    expect(run("BITFIELD c INCRBY u8 #1 10")).toBe("1) (integer) 4");
    run("BITFIELD c SET u8 #1 250");
    expect(run("BITFIELD c OVERFLOW SAT INCRBY u8 #1 10")).toBe("1) (integer) 255");
    expect(run("BITFIELD c OVERFLOW FAIL INCRBY u8 #1 1")).toBe("1) (nil)");
    expect(run("BITFIELD c GET i8 #1 GET u4 8")).toBe("1) (integer) -1\n2) (integer) 15");
    expect(run("BITFIELD c GET u64 0")).toMatch(/u64 is not supported/);
  });
  it("lists offsets and rounds a page up to a byte", () => {
    const { run } = boot([1, 3, 4, 12].map((i) => `SETBIT b ${i} 1`));
    expect(run("BITRANGEINTARRAY b 0 -1").match(/\d+$/gm)).toEqual(["1", "3", "4", "12"]);
    expect(run("BITRANGEINTARRAY b 0 -1 LIMIT 1").match(/\d+$/gm)).toEqual(["1", "3", "4"]);
    expect(run("BITRANGEINTARRAY b 0 15 BIT LIMIT 1").match(/\d+$/gm)).toEqual(["1"]);
    expect(run("BITRANGEINTARRAY b 8 15 BIT ZEROS").match(/\d+$/gm)).toEqual(["8", "9", "10", "11", "13", "14", "15"]);
  });
});

describe("HyperLogLog", () => {
  it("hashes to a register and a run", () => {
    expect(murmur64("")).toBeTypeOf("bigint");
    for (const e of ["a", "user:1", "12345678", "123456789"]) {
      const { hash, index, count } = patLen(e);
      expect(index).toBe(Number(hash % 16384n));
      expect((hash >> 14n) & ((1n << BigInt(count)) - 1n)).toBe(1n << BigInt(count - 1));
    }
  });
  it("starts at 18 bytes, turns dense, and stays within a few percent", () => {
    const { r, run } = boot(["PFADD h"]);
    expect(run("STRLEN h")).toBe("(integer) 18");
    for (let i = 0; i < 20; i++) r.call(["PFADD", "h", ...Array.from({ length: 500 }, (_, j) => `u${i * 500 + j}`)]);
    expect(run("STRLEN h")).toBe(`(integer) ${DENSE_SIZE}`);
    expect(DENSE_SIZE).toBe(12304);
    const n = Number(run("PFCOUNT h").split(" ")[1]);
    expect(Math.abs(n - 10000) / 10000).toBeLessThan(0.03);
    expect(run("PFADD h u1 u2")).toBe("(integer) 0");
    r.exec("PFCOUNT h");
    expect(r.notes.join()).toContain("saved the last result");
  });
  it("counts a union once, and refuses other strings", () => {
    const { run } = boot(["PFADD a x y z", "PFADD b y z w", "PFMERGE c a b", "SET s hello"]);
    expect(run("PFCOUNT c")).toBe("(integer) 4");
    expect(run("PFCOUNT a b")).toBe("(integer) 4");
    expect(run("PFCOUNT s")).toBe("(error) WRONGTYPE Key is not a valid HyperLogLog string value.");
    expect(run("PFADD s x")).toMatch(/not a valid/);
  });
  it("has the promised spread over many counters", () => {
    const rng = makeRng(3);
    let sq = 0;
    for (let k = 0; k < 60; k++) {
      // Registers of 20,000 ideal hashes, drawn directly instead of hashing strings.
      const regs = new Uint8Array(16384);
      for (let i = 0; i < 20000; i++) {
        const at = Math.floor(rng() * 16384);
        regs[at] = Math.max(regs[at], 1 + Math.floor(-Math.log2(1 - rng())));
      }
      sq += ((estimate(regs) - 20000) / 20000) ** 2;
    }
    expect(Math.sqrt(sq / 60)).toBeGreaterThan(0.004);
    expect(Math.sqrt(sq / 60)).toBeLessThan(0.012);
  });
  it("keeps every register when it becomes dense", () => {
    const { r } = boot([], { "hll-sparse-max-bytes": "60" });
    const want = new Uint8Array(16384);
    for (let i = 0; i < 40; i++) {
      r.call(["PFADD", "h", `k${i}`]);
      const p = patLen(`k${i}`);
      want[p.index] = Math.max(want[p.index], p.count);
    }
    const v = r.db.get("h")!.value;
    expect(v.type === "string" && v.s.length).toBe(DENSE_SIZE);
    expect(registers(bytesOf(v.type === "string" ? v.s : ""))).toEqual(want);
  });
});

describe("geo", () => {
  it("matches the documented example", () => {
    const { run } = boot(["GEOADD Sicily 13.361389 38.115556 Palermo 15.087269 37.502669 Catania"]);
    expect(run("GEODIST Sicily Palermo Catania")).toBe('"166274.1516"');
    expect(run("GEOHASH Sicily Palermo Catania")).toBe('1) "sqc8b49rny0"\n2) "sqdtr74hyu0"');
    expect(run("ZSCORE Sicily Palermo")).toBe('"3479099956230698"');
    expect(run("TYPE Sicily")).toBe("zset");
    expect(run("GEOSEARCH Sicily FROMLONLAT 15 37 BYRADIUS 200 km ASC")).toBe('1) "Catania"\n2) "Palermo"');
    expect(run("GEOADD Sicily 1 86 x")).toMatch(/invalid longitude,latitude pair 1.000000,86.000000/);
  });
  it("loses less than a metre and orders cells by prefix", () => {
    const rng = makeRng(8);
    for (let i = 0; i < 300; i++) {
      const [lon, lat] = [(rng() - 0.5) * 360, (rng() - 0.5) * 160];
      const s = scoreOf(lon, lat);
      expect(Number.isSafeInteger(s)).toBe(true);
      expect(distance(lon, lat, ...decode(s))).toBeLessThan(0.6);
    }
  });
  it("never misses a member that a full scan would find", () => {
    const rng = makeRng(21);
    for (let i = 0; i < 400; i++) {
      const lon = 2.24 + rng() * 0.22;
      const lat = 48.785 + rng() * 0.14;
      const shape: Shape = rng() < 0.5 ? { lon, lat, by: "radius", radius: 100 + rng() * 6000 } : { lon, lat, by: "box", width: 100 + rng() * 9000, height: 100 + rng() * 9000 };
      const all = PLACES.filter((p) => {
        const [x, y] = decode(p.score);
        return shape.by === "radius" ? distance(lon, lat, x, y) <= shape.radius : distance(x, y, lon, y) <= shape.width / 2 && distance(lon, y, lon, lat) <= shape.height / 2;
      });
      const v = look(shape);
      expect(v.hits.map((h) => h.ele).sort()).toEqual(all.map((p) => p.ele).sort());
      expect(v.cells).toBeLessThanOrEqual(9);
      expect(v.candidates).toBeGreaterThanOrEqual(v.hits.length);
    }
  });
  it("puts a point into the cell whose bits start its score", () => {
    const p = PLACES[7];
    const centre = areas({ lon: p.lon, lat: p.lat, by: "radius", radius: 800 })[0].cell;
    const [min, max] = scoresOf(centre);
    expect(p.score >= min && p.score < max).toBe(true);
    const b = boxOf(centre);
    expect(p.lon >= b.lon[0] && p.lon < b.lon[1] && p.lat >= b.lat[0] && p.lat < b.lat[1]).toBe(true);
    expect(scoreBits(p.score)).toHaveLength(52);
    expect(stepsFor(0, 0)).toBe(26);
    expect(stepsFor(1000, 85)).toBe(stepsFor(1000, 0) - 2);
  });
});

describe("streams", () => {
  it("makes IDs that never go back", () => {
    const { run, clock } = boot();
    expect(run("XADD s * a 1")).toBe('"5000-0"');
    expect(run("XADD s * a 1")).toBe('"5000-1"');
    clock.t = 4000;
    expect(run("XADD s * a 1")).toBe('"5000-2"');
    expect(run("XADD s 6000-* a 1")).toBe('"6000-0"');
    expect(run("XADD s 6000-0 a 1")).toMatch(/equal or smaller/);
    expect(run("XADD none NOMKSTREAM * a 1")).toBe("(nil)");
  });
  it("stores names once per node and drops nodes only when they are empty", () => {
    const { run, stream } = boot([], { "stream-node-max-entries": "3" });
    for (let i = 1; i <= 7; i++) run(`XADD s ${i}-0 ${i === 2 ? "other" : "f"} v`);
    const s = stream("s");
    expect(s.nodes.map((n) => idText(n.master))).toEqual(["1-0", "4-0", "7-0"]);
    expect(s.nodes[0].entries.map((e) => e.same)).toEqual([true, false, true]);
    run("XDEL s 4-0 5-0");
    expect(s.nodes).toHaveLength(3);
    expect(s.maxDeleted.ms).toBe(5n);
    run("XDEL s 6-0");
    expect(s.nodes).toHaveLength(2);
    expect(run("XLEN s")).toBe("(integer) 4");
    run("XDEL s 1-0 2-0 3-0 7-0");
    expect(run("XLEN s")).toBe("(integer) 0");
    expect(run("EXISTS s")).toBe("(integer) 1");
    expect(run("XADD s 7-0 f v")).toMatch(/equal or smaller/);
  });
  it("sizes a node like the listpack it is", () => {
    const { stream } = boot(["XADD s 1-0 name ana", "XADD s 1-1 name bo", "XADD s 300-0 age 7 x y"]);
    const n = stream("s").nodes[0];
    expect(nodeBytes(n)).toBe(lpBytes(["3", "0", "1", "name", "0", "2", "0", "0", "ana", "4", "2", "0", "1", "bo", "4", "0", "299", "0", "2", "age", "7", "x", "y", "8"]));
    expect(streamParts(stream("s")).find((p) => p.label.startsWith("Listpack"))?.requested).toBe(4096);
  });
  it("trims by whole nodes with ~ and to the entry without", () => {
    const { run, stream } = boot([], { "stream-node-max-entries": "4" });
    for (let i = 1; i <= 12; i++) run(`XADD s ${i}-0 f v`);
    expect(run("XTRIM s MAXLEN ~ 6")).toBe("(integer) 4");
    expect(run("XTRIM s MAXLEN ~ 6")).toBe("(integer) 0");
    expect(run("XTRIM s MAXLEN 6")).toBe("(integer) 2");
    expect(stream("s").nodes[0].entries.filter((e) => e.deleted)).toHaveLength(2);
    expect(run("XTRIM s MINID 9")).toBe("(integer) 2");
    expect(stream("s").nodes).toHaveLength(1);
    expect(run("XTRIM s MAXLEN 5 LIMIT 3")).toMatch(/without the special ~ option/);
  });
  it("shares radix tree nodes between IDs with a common start", () => {
    const { stream } = boot(["XADD s 1-0 f v"]);
    expect(raxNodes(stream("s"))).toEqual([32]);
    const b = boot([], { "stream-node-max-entries": "1" });
    for (const i of [1, 2, 3]) b.run(`XADD s ${i}-0 f v`);
    // Seven shared bytes, one branch, and three tails of eight bytes.
    expect(raxNodes(b.stream("s"))).toHaveLength(5);
  });
  it("reads, groups and recovers", () => {
    const { run, clock } = boot(["XADD s 1-0 f a", "XADD s 2-0 f b", "XGROUP CREATE s g 0"]);
    expect(run("XREAD COUNT 1 STREAMS s 1-0")).toContain('"2-0"');
    expect(run("XREAD BLOCK 0 STREAMS s $")).toMatch(/LAB BLOCK/);
    expect(run("XREADGROUP GROUP g ana COUNT 1 STREAMS s >")).toContain('"1-0"');
    expect(run("XREADGROUP GROUP g bo STREAMS s >")).toContain('"2-0"');
    expect(run("XREADGROUP GROUP g bo STREAMS s >")).toBe("(nil)");
    clock.t += 9000;
    expect(run("XACK s g 2-0")).toBe("(integer) 1");
    expect(run("XPENDING s g - + 10")).toBe('1) 1) "1-0"\n   2) "ana"\n   3) (integer) 9000\n   4) (integer) 1');
    expect(run("XAUTOCLAIM s g bo 5000 0")).toContain('"1-0"');
    expect(run("XPENDING s g - + 10 bo")).toContain("(integer) 2");
    expect(run("XINFO GROUPS s")).toContain('"lag"');
    expect(run("XINFO STREAM s")).toContain('"idmp-duration"');
    expect(run("XDELEX s IDS 1 1-0")).toMatch(/LAB/);
  });
  it("counts as a change for WATCH", () => {
    const { run } = boot(["XADD s 1-0 f a", "WATCH s", "XADD s 2-0 f b", "MULTI", "XLEN s"]);
    expect(run("EXEC")).toBe("(nil)");
  });
});

describe("data models", () => {
  it("run without errors at every size and answer the same question", () => {
    for (const c of CASES)
      for (const n of c.sizes.slice(0, 2))
        for (const m of c.models) {
          const x = measure(m, n);
          expect(x.memory, `${c.id} ${m.id}`).toBeGreaterThan(0);
          for (const s of [...x.read.shown, ...x.update.shown]) expect(s.reply, s.line).not.toMatch(/\(error\)|\(nil\)/);
        }
  });
  it("order the models as the lessons say", () => {
    const mem = (id: string, n: number) => Object.fromEntries(CASES.find((c) => c.id === id)!.models.map((m) => [m.id, measure(m, n).memory]));
    const p = mem("profile", 20);
    expect(p.keys).toBeGreaterThan(2 * p.hash);
    const v = mem("visitors", 10000);
    expect(v.set).toBeGreaterThan(20 * v.bitmap);
    expect(v.sparse).toBeGreaterThan(1e6);
    expect(v.hll).toBeLessThan(16000);
    const f = mem("feed", 1000);
    expect(f.list).toBeLessThan(f.stream);
    expect(f.zset).toBeGreaterThan(3 * f.list);
    const t = measure(CASES[0].models[1], 100);
    expect(t.read.bytesIn).toBeGreaterThan(20 * measure(CASES[0].models[0], 100).read.bytesIn);
  });
});

describe("HyperLogLog bench", () => {
  it("tracks the true count beside the estimate", () => {
    expect(unionSize([[0, 10], [5, 20], [30, 31]])).toBe(21);
    let s = hllReducer(initHll(), { type: "visit", key: "mon", from: 0, n: 6000 });
    const before = estimateOf(s, ["mon"]);
    s = hllReducer(s, { type: "visit", key: "tue", from: 5000, n: 2000 });
    expect(estimateOf(s, ["mon"])).toBe(before);
    expect(trueCount(s, ["mon", "tue"])).toBe(7000);
    s = hllReducer(s, { type: "merge" });
    expect(estimateOf(s, ["both"])).toBe(estimateOf(s, ["mon", "tue"]));
  });
});

