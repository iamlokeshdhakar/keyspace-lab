import { describe, expect, it } from "vitest";
import { evictionScore, lfuLogIncr } from "@/engine/evict";
import { aofReducer, initAof, type AofAction, type AofState } from "@/sims/aof";
import { clusterHealth, clusterReducer, crc16, hashedPart, initCluster, keySlot, ownerOf, primaries, route, SLOTS, slotsOf } from "@/sims/cluster";
import { runLoop } from "@/sims/eventloop";
import { perfectLru, replay, skewedReads } from "@/sims/evictlab";
import { expiriesPerSecond, expiryReducer, initExpiry } from "@/sims/expiry";
import { runLimiter, runRace, traffic } from "@/sims/ratelimit";
import { initRdb, rdbReducer, type RdbAction, type RdbState } from "@/sims/rdb";
import { initRepl, replReducer, type ReplAction, type ReplState } from "@/sims/replication";

const times = <T,>(n: number, x: T) => Array.from({ length: n }, () => x);

describe("cluster", () => {
  it("matches the CRC16 check value and known slots", () => {
    expect(crc16("123456789")).toBe(0x31c3);
    expect(keySlot("foo")).toBe(12182);
    expect(keySlot("{user1000}.following")).toBe(keySlot("{user1000}.followers"));
    expect(hashedPart("foo{}{bar}")).toBe("foo{}{bar}");
    expect(hashedPart("foo{{bar}}zap")).toBe("{bar");
  });
  it("answers ASK during a move and MOVED after it", () => {
    let s = initCluster();
    for (const k of ["{m}:1", "{m}:2"]) s = route(s, "SET", k).state;
    const slot = keySlot("{m}:1");
    const to = ["A", "B", "C"].find((n) => n !== ownerOf(s.ranges, slot))!;
    s = clusterReducer(s, { type: "startMove", slot, to });
    s = clusterReducer(s, { type: "moveKey" });
    const moved = s.migrating!.moved[0];
    const other = moved === "{m}:1" ? "{m}:2" : "{m}:1";
    expect(route(s, "GET", moved).hops.map((h) => h.kind)).toEqual(["ASK", "ok"]);
    expect(route(s, "GET", other).hops.map((h) => h.kind)).toEqual(["ok"]);
    s = clusterReducer(clusterReducer(s, { type: "finishMove" }), { type: "moveKey" });
    s = clusterReducer(s, { type: "finishMove" });
    const first = route(s, "GET", moved);
    expect(first.hops.map((h) => h.kind)).toEqual(["MOVED", "ok"]);
    expect(route(first.state, "GET", moved).hops.map((h) => h.kind)).toEqual(["ok"]);
  });
  it("moves only the slots that have to move when a server joins", () => {
    let s = initCluster();
    for (const share of [4096, 3276, 2730]) {
      const before = s.ranges;
      s = clusterReducer(clusterReducer(s, { type: "addNode" }), { type: "rebalance" });
      const newest = primaries(s).at(-1)!.id;
      let moved = 0;
      for (let slot = 0; slot < SLOTS; slot++) {
        if (ownerOf(before, slot) === ownerOf(s.ranges, slot)) continue;
        moved++;
        expect(ownerOf(s.ranges, slot)).toBe(newest);
      }
      expect(moved).toBe(share);
      expect(slotsOf(s, newest)).toBe(share);
    }
  });
  it("fails over with a majority, and stops without coverage", () => {
    let s = clusterReducer(initCluster(), { type: "toggle", id: "A" });
    expect(clusterHealth(s).ok).toBe(true);
    expect(ownerOf(s.ranges, 0)).toBe("A1");
    s = clusterReducer(s, { type: "toggle", id: "A1" });
    expect(clusterHealth(s)).toMatchObject({ ok: false, majority: true });
    expect(clusterHealth(clusterReducer(s, { type: "coverage", on: false })).ok).toBe(true);
  });
});

describe("persistence", () => {
  const rdb = (as: RdbAction[], s: RdbState = initRdb()) => as.reduce(rdbReducer, s);
  it("copies a page once and saves the state at the fork", () => {
    let s = rdb([{ type: "bgsave" }, { type: "write", key: "k1" }, { type: "write", key: "k2" }]);
    expect(s.child?.copied).toEqual([0]);
    s = rdb(times(4, { type: "tick" as const }), s);
    expect(s.dump?.data.k1).toBe("v1");
    expect(s.dirty).toBe(2);
    s = rdb([{ type: "crash" }, { type: "restart" }], s);
    expect(s.lost).toEqual(["k1", "k2"]);
  });
  it("keeps the previous file when a save is interrupted", () => {
    let s = rdb([{ type: "bgsave" }, ...times(4, { type: "tick" as const })]);
    s = rdb([{ type: "add" }, { type: "bgsave" }, { type: "tick" }, { type: "crash" }, { type: "restart" }], s);
    expect(Object.keys(s.data)).toHaveLength(16);
  });
  const aof = (as: AofAction[], s: AofState = initAof()) => as.reduce(aofReducer, s);
  const w: AofAction = { type: "write", key: "hits" };
  const t: AofAction = { type: "tick" };
  it("everysec survives a killed process but not a power cut", () => {
    expect(aof([w, t, w, t, { type: "kill" }]).outcome?.lostAcked).toBe(0);
    expect(aof([w, t, w, t, { type: "power" }]).outcome?.lostAcked).toBe(2);
    expect(aof([w, ...times(11, t), { type: "power" }]).outcome?.lostAcked).toBe(0);
  });
  it("always never loses an acknowledged write", () => {
    const start = initAof("always");
    for (let k = 0; k < 6; k++) {
      const s = aof([...times(k, w), ...times(k % 2, t), w, { type: "power" }], start);
      expect(s.outcome?.lostAcked).toBe(0);
    }
  });
  it("recovers the same data after a rewrite", () => {
    let s = aof([...times(20, w), t, { type: "rewrite" }, ...times(5, w), ...times(30, t)]);
    expect(s.base?.data.hits).toBe(20);
    s = aof([{ type: "kill" }, { type: "restart" }], s);
    expect(s.data.hits).toBe(25);
    s = aof([{ type: "rewrite" }, t, { type: "power" }, { type: "restart" }], s);
    expect(s.data.hits).toBe(25);
  });
});

describe("replication", () => {
  const run = (as: ReplAction[], s: ReplState = initRepl()) => as.reduce(replReducer, s);
  const w: ReplAction = { type: "write", key: "cart:1" };
  it("resyncs partially inside the backlog and fully outside it", () => {
    const cut: ReplAction = { type: "disconnect", id: "node-b" };
    const back: ReplAction = { type: "reconnect", id: "node-b" };
    expect(run([cut, w, w, w, back]).replicas[0]).toMatchObject({ partial: 1, full: 0 });
    expect(run([cut, ...times(12, w), back]).replicas[0]).toMatchObject({ partial: 0, full: 1 });
    expect(run([{ type: "backlog", size: 600 }, cut, ...times(12, w), back]).replicas[0]).toMatchObject({ partial: 1 });
  });
  it("delivers in order, and never continues an incomplete copy", () => {
    let s = run([{ type: "delay", id: "node-b", delay: 5 }, w, { type: "delay", id: "node-b", delay: 1 }, w, ...times(5, { type: "tick" as const })]);
    expect(s.replicas[0]).toMatchObject({ offset: 60, data: s.primary.data });
    // The old primary has writes of its own. Breaking its full sync must not turn into a partial one.
    s = run([{ type: "delay", id: "node-b", delay: 5 }, { type: "delay", id: "node-c", delay: 5 }, w, w, { type: "failover" }, { type: "reconnect", id: "node-a" }, ...times(4, w), { type: "disconnect", id: "node-a" }, { type: "reconnect", id: "node-a" }]);
    expect(s.replicas.find((r) => r.id === "node-a")).toMatchObject({ full: 2, partial: 0 });
  });
  it("loses what never arrived when it fails over", () => {
    let s = run([{ type: "delay", id: "node-b", delay: 5 }, { type: "delay", id: "node-c", delay: 5 }, w, w, w, w, { type: "tick" }, { type: "failover" }]);
    expect(s.primary.data["cart:1"]).toBe(1);
    expect(s.log.some((l) => /4 confirmed changes \(120 bytes\)/.test(l.text))).toBe(true);
    s = run([{ type: "reconnect", id: "node-a" }], s);
    expect(s.replicas.find((r) => r.id === "node-a")).toMatchObject({ full: 1 });
    s = run(times(20, { type: "tick" as const }), s);
    for (const r of s.replicas) expect(r.data).toEqual(s.primary.data);
  });
});

describe("eviction", () => {
  it("prefers old keys for LRU and rare keys for LFU", () => {
    const m = { key: "a", lru: 0, freq: 5, ldt: 0, expireAt: null };
    expect(evictionScore(m, "allkeys-lru", 9000)).toBe(9000);
    expect(evictionScore({ ...m, freq: 9 }, "allkeys-lfu", 0)).toBeLessThan(evictionScore(m, "allkeys-lfu", 0));
    expect(lfuLogIncr(5, 10, 0.99)).toBe(6);
    expect(lfuLogIncr(100, 10, 0.5)).toBe(100);
  });
  it("chooses better victims with more samples", () => {
    const acc = skewedReads(1500, 120);
    const avg = [1, 5, 10].map((samples) => {
      const ev = replay(acc, { policy: "allkeys-lru", samples, capacity: 40, fillOnMiss: true }).evictions;
      return ev.reduce((n, e) => n + e.trueRank, 0) / ev.length;
    });
    expect(avg[0]).toBeGreaterThan(avg[1]);
    expect(avg[1]).toBeGreaterThan(avg[2]);
  });
  it("comes close to a perfect LRU with ten samples", () => {
    const acc = skewedReads(1500, 600);
    const hit = (samples: number) => replay(acc, { policy: "allkeys-lru", samples, capacity: 200, fillOnMiss: true, seed: 21 }).hits / 1500;
    expect(perfectLru(acc, 200) - hit(10)).toBeLessThan(0.01);
    expect(perfectLru(acc, 200) - hit(1)).toBeGreaterThan(0.02);
  });
  it("refuses writes under volatile policies without TTLs", () => {
    const acc = Array.from({ length: 14 }, (_, i) => ({ t: "set" as const, key: `k${i}` }));
    expect(replay(acc, { policy: "volatile-lru", samples: 5, capacity: 12 }).refused).toBe(2);
    expect(replay(acc, { policy: "allkeys-lru", samples: 5, capacity: 12 }).refused).toBe(0);
  });
});

describe("expiry", () => {
  it("leaves expired keys in memory until somebody deletes them", () => {
    let s = initExpiry("same", false);
    s = expiryReducer(s, { type: "tick", cycles: 110 });
    expect(s.keys.filter((k) => k.gone)).toHaveLength(0);
    s = expiryReducer(s, { type: "read", id: 3 });
    expect(s.keys[2].gone).toBe("lazy");
    s = expiryReducer(expiryReducer(s, { type: "active", on: true }), { type: "tick" });
    expect(s.keys.every((k) => k.gone)).toBe(true);
    expect(s.cycles[0].batches.length).toBeGreaterThan(5);
  });
  it("spreads a wave with jitter and loses no key", () => {
    const none = expiriesPerSecond(1000, 60000, 0);
    const some = expiriesPerSecond(1000, 60000, 40);
    expect(Math.max(...none)).toBe(1000);
    expect(Math.max(...some)).toBeLessThan(100);
    expect(some.reduce((a, b) => a + b, 0)).toBe(1000);
  });
});

describe("event loop", () => {
  const base = { clients: 10, thinkUs: 100, rttUs: 200, readUs: 4, execUs: 3, writeUs: 4, ioThreads: 1, slowAtUs: 4000, slowUs: 0, durationUs: 20000 };
  it("runs one command at a time", () => {
    const r = runLoop({ ...base, slowUs: 5000, ioThreads: 4 }).requests.slice().sort((a, b) => a.execStart - b.execStart);
    for (let i = 1; i < r.length; i++) expect(r[i].execStart).toBeGreaterThanOrEqual(r[i - 1].execEnd - 1e-6);
  });
  it("makes everybody wait for a slow command", () => {
    const calm = runLoop(base);
    const slow = runLoop({ ...base, slowUs: 5000 });
    expect(slow.p99).toBeGreaterThan(calm.p99 * 3);
    expect(slow.requests.filter((r) => r.execStart - r.arrived > 1000).length).toBe(9);
  });
  it("frees the main thread when I/O dominates", () => {
    const p = { ...base, clients: 40, thinkUs: 0, readUs: 20, writeUs: 20, execUs: 2 };
    const rate = (n: number) => runLoop({ ...p, ioThreads: n }).requests.length;
    expect(rate(4)).toBeGreaterThan(rate(1) * 1.5);
    const cpu = { ...p, readUs: 1, writeUs: 1, execUs: 40 };
    expect(runLoop({ ...cpu, ioThreads: 8 }).requests.length).toBeLessThan(runLoop(cpu).requests.length * 1.2);
  });
});

describe("rate limiter", () => {
  it("shows what each window lets through at the edge", () => {
    const t = traffic("boundary", 10, 60000);
    expect(runLimiter("fixed", t, 10, 60000).worstWindow).toBe(20);
    expect(runLimiter("log", t, 10, 60000).worstWindow).toBe(10);
    // An estimate: it overshoots a little after a late burst, and a bucket refills as it goes.
    expect(runLimiter("counter", t, 10, 60000).worstWindow).toBeLessThanOrEqual(12);
    expect(runLimiter("bucket", t, 10, 60000).worstWindow).toBeLessThanOrEqual(12);
  });
  it("only races when the read and the write are apart", () => {
    expect(runRace("getset", 5, 9, 10).allowed).toBe(5);
    expect(runRace("incr", 5, 9, 10)).toMatchObject({ allowed: 1, final: 14 });
    expect(runRace("lua", 5, 9, 10)).toMatchObject({ allowed: 1, final: 10 });
  });
});
