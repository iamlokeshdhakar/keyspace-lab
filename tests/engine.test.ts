import { describe, expect, it } from "vitest";
import { setOp } from "@/engine/commands";
import { Dict } from "@/engine/dict";
import { MiniRedis } from "@/engine/redis";
import { encodeCommand, encodeReply, formatReply } from "@/engine/reply";
import { fitsEmbedded, intsetWidth, lpBytes, lpEntry, sdsAppend, sdsNew, sizeClass } from "@/engine/sizes";
import { SkipList, type TraceHop } from "@/engine/skiplist";
import { indexBuckets, leafRequest, ordered, scoreEncoding, size, ZTree, type ZNode } from "@/engine/zbtree";
import { globMatch, makeRng, splitArgs } from "@/engine/util";

const boot = (lines: string[] = [], config = {}) => {
  const clock = { t: 1_000_000 };
  const r = new MiniRedis({ now: () => clock.t, config });
  for (const l of lines) r.exec(l);
  return { r, clock, run: (l: string) => formatReply(r.exec(l).reply), enc: (k: string) => r.lookup(k, "peek")?.value.enc };
};

describe("sizes", () => {
  it("rounds up to jemalloc classes", () => {
    expect([1, 8, 9, 33, 64, 65, 81, 128, 129, 161, 257].map(sizeClass)).toEqual([8, 8, 16, 40, 64, 80, 96, 128, 160, 192, 320]);
  });
  it("embeds a value when key and value fit 41 bytes together", () => {
    expect(fitsEmbedded(1, 40)).toBe(true);
    expect(fitsEmbedded(1, 41)).toBe(false);
    expect(fitsEmbedded(30, 12)).toBe(false);
  });
  it("doubles an SDS when an append doesn't fit", () => {
    const s = sdsAppend(sdsNew(10), 10);
    expect(s.requested).toBe(40);
    expect(s.sds.len).toBe(20);
    expect(s.sds.alloc).toBeGreaterThanOrEqual(40);
    expect(sdsAppend(s.sds, 10).reallocated).toBe(false);
  });
  it("sizes listpack entries like lpEncodeGetType", () => {
    expect(["7", "127", "128", "300", "40000", "hello"].map((x) => lpEntry(x).total)).toEqual([2, 2, 3, 3, 5, 7]);
    expect(lpEntry("007").kind).toMatch(/str/);
    expect(lpBytes([])).toBe(7);
  });
  it("widens an intset by its largest member", () => {
    expect([32767n, 32768n, 2147483648n].map(intsetWidth)).toEqual([2, 4, 8]);
  });
});

describe("encodings cross the documented thresholds", () => {
  it("strings", () => {
    const { r, run, enc } = boot();
    run("SET a 123");
    expect(enc("a")).toBe("int");
    run(`SET a ${"x".repeat(40)}`);
    expect(enc("a")).toBe("embstr");
    run(`SET a ${"x".repeat(41)}`);
    expect(enc("a")).toBe("raw");
    run("SET a 1");
    run("APPEND a 2");
    expect(enc("a")).toBe("raw");
    expect(r.memoryParts(r.db.get("a")!)).toHaveLength(2);
  });
  it("lists convert at the limit and return when one node is at most half full", () => {
    const { run, enc } = boot([], { "list-max-listpack-size": "4" });
    run("RPUSH q 1 2 3 4");
    expect(enc("q")).toBe("listpack");
    run("RPUSH q 5");
    expect(enc("q")).toBe("quicklist");
    run("LPOP q 2");
    expect(enc("q")).toBe("quicklist");
    run("LPOP q 2");
    expect(enc("q")).toBe("listpack");
  });
  it("hashes never convert back", () => {
    const { run, enc } = boot([], { "hash-max-listpack-entries": "2" });
    run("HSET h a 1 b 2");
    expect(enc("h")).toBe("listpack");
    run("HSET h c 3");
    expect(enc("h")).toBe("hashtable");
    run("HDEL h a b");
    expect(enc("h")).toBe("hashtable");
    run(`HSET g f ${"v".repeat(65)}`);
    expect(enc("g")).toBe("hashtable");
  });
  it("sets go intset, listpack, hashtable", () => {
    const { run, enc } = boot();
    run("SADD s 1 2");
    expect(enc("s")).toBe("intset");
    run("SADD s x");
    expect(enc("s")).toBe("listpack");
    run(`SADD s ${Array.from({ length: 130 }, (_, i) => `m${i}`).join(" ")}`);
    expect(enc("s")).toBe("hashtable");
  });
  it("sorted sets", () => {
    const { run, enc } = boot([], { "zset-max-listpack-entries": "2" });
    run("ZADD z 1 a 2 b");
    expect(enc("z")).toBe("listpack");
    run("ZADD z 3 c");
    expect(enc("z")).toBe("btree");
    const old = new MiniRedis({ profile: "7.0", config: { "zset-max-listpack-entries": "2" } });
    old.exec("ZADD z 1 a 2 b 3 c");
    expect(old.db.get("z")?.value.enc).toBe("skiplist");
  });
});

describe("expiry inside a value", () => {
  it("answers HEXPIRE per field, and a write clears the time", () => {
    const { run, enc, clock } = boot(["HSET h a 1 b 2 c 3"]);
    expect(run("HEXPIRE h 100 FIELDS 2 a nope")).toBe("1) (integer) 1\n2) (integer) -2");
    expect(enc("h")).toBe("listpackex");
    expect(run("HTTL h FIELDS 2 a b")).toBe("1) (integer) 100\n2) (integer) -1");
    expect(run("HEXPIRE h 50 GT FIELDS 2 a b")).toBe("1) (integer) 0\n2) (integer) 0");
    expect(run("HEXPIRE h 50 LT FIELDS 1 b")).toBe("1) (integer) 1");
    expect(run("HEXPIRE h 0 FIELDS 1 c")).toBe("1) (integer) 2");
    expect(run("HSET h b 9")).toBe("(integer) 0");
    expect(run("HPERSIST h FIELDS 2 a b")).toBe("1) (integer) 1\n2) (integer) -1");
    expect(enc("h")).toBe("listpackex");
    run("HPEXPIRE h 5 FIELDS 1 a");
    run("HINCRBY h a 1");
    clock.t += 6;
    expect(run("HLEN h")).toBe("(integer) 2");
    expect(run("HGETALL h")).not.toMatch(/"a"/);
    expect(run("HGET h a")).toBe("(nil)");
    expect(run("HLEN h")).toBe("(integer) 1");
  });
  it("checks HEXPIRE arguments in the server's order", () => {
    const { run } = boot(["SET s x"]);
    expect(run("HEXPIRE s 1 FIELDS 1 a")).toMatch(/WRONGTYPE/);
    expect(run("HEXPIRE h -1 FIELDS 1 a")).toMatch(/must be >= 0/);
    expect(run("HEXPIRE h 1 FIELDS 2 a")).toBe("(error) ERR wrong number of arguments");
    expect(run("HEXPIRE h 1 NX GT FIELDS 1 a")).toMatch(/Multiple condition flags/);
    expect(run("HEXPIRE h 1 a b c")).toBe("(error) ERR unknown argument: a");
    expect(run("HTTL h FIELDS 2 a")).toMatch(/`numfields` parameter must match/);
    expect(run("SEXPIRE t 1 NX XX GT")).toMatch(/missing MEMBERS argument/);
    expect(run("STTL t MEMBERS 0 a")).toMatch(/Number of members must be a positive integer/);
  });
  it("gives set members a time, and keeps it through SMOVE and the STORE commands", () => {
    const { r, run, enc, clock } = boot(["SADD s 1 2 3", "SADD d 1"]);
    expect(enc("s")).toBe("intset");
    expect(run("SEXPIRE s 100 GT MEMBERS 1 1")).toBe("1) (integer) 0");
    expect(enc("s")).toBe("intset");
    run("SEXPIRE s 100 MEMBERS 1 1");
    expect(enc("s")).toBe("listpackex");
    run("SUNIONSTORE u s d");
    expect(run("STTL u MEMBERS 2 1 2")).toBe("1) (integer) 100\n2) (integer) -1");
    run("SMOVE s d 1");
    expect(run("STTL d MEMBERS 1 1")).toBe("1) (integer) 100");
    clock.t += 100_001;
    expect(run("SCARD d")).toBe("(integer) 1");
    expect(run("SMEMBERS d")).toBe("(empty array)");
    expect(run("SISMEMBER d 1")).toBe("(integer) 0");
    expect(r.db.has("d")).toBe(false);
  });
  it("adds with SADDEX all or nothing", () => {
    const { run } = boot(["SADD s a"]);
    expect(run("SADDEX s MNX EX 10 MEMBERS 2 a b")).toBe("(integer) 0");
    expect(run("SADDEX s EX 10 MEMBERS 2 a b")).toBe("(integer) 1");
    expect(run("SADDEX s KEEPTTL MEMBERS 1 a")).toBe("(integer) 0");
    expect(run("SADDEX s MEMBERS 1 a")).toBe("(integer) 1");
    expect(run("STTL s MEMBERS 2 a b")).toBe("1) (integer) -1\n2) (integer) 10");
    expect(run("SADDEX s EXAT 1 MEMBERS 2 b new")).toBe("(integer) 1");
    expect(run("SMEMBERS s")).toMatch(/^1\) "a"$/);
  });
  it("removes what is due by time, keeping the table's limits", () => {
    const { r, run, enc, clock } = boot(["SET other v"], { "hash-max-listpack-entries": "2" });
    run("HSET h a 1 b 2");
    run("HPEXPIRE h 10 FIELDS 1 a");
    run("HSET h c 3");
    expect(enc("h")).toBe("hashtable");
    expect(run("HPTTL h FIELDS 1 a")).toBe("1) (integer) 10");
    clock.t += 11;
    expect(r.activeSubexpire()).toEqual([{ key: "h", name: "a" }]);
    expect(run("HLEN h")).toBe("(integer) 2");
  });
  it("doesn't exist on a 7.0 server", () => {
    const old = new MiniRedis({ profile: "7.0" });
    expect(formatReply(old.exec("HEXPIRE h 1 FIELDS 1 a").reply)).toMatch(/unknown command/);
    expect(formatReply(old.exec("CONFIG SET hash-min-template-entries 1").reply)).toMatch(/Unknown option/);
  });
});

describe("compact hashes", () => {
  it("shares one template per set of names, whatever the order they came in", () => {
    const { r, run, enc } = boot([], { "hash-min-template-entries": "2" });
    run("HSET u:1 name Ana city Rome");
    run("HSET u:2 city Oslo name Bo");
    expect([enc("u:1"), enc("u:2")]).toEqual(["template-listpack", "template-listpack"]);
    expect(r.templates()).toHaveLength(1);
    expect(r.templates()[0]).toMatchObject({ keys: 2, tmpl: { id: 0, fields: ["city", "name"] } });
    run("HSET u:2 phone 5");
    expect(r.templates().map((t) => [t.tmpl.id, t.keys])).toEqual([[0, 1], [1, 1]]);
    run("HDEL u:2 phone");
    expect(r.templates()).toHaveLength(1);
    expect(run("HGETALL u:2")).toBe('1) "city"\n2) "Oslo"\n3) "name"\n4) "Bo"');
    run(`HSET u:1 name ${"x".repeat(65)}`);
    expect(enc("u:1")).toBe("template-array");
    run("HEXPIRE u:2 9 FIELDS 1 name");
    expect(enc("u:2")).toBe("listpackex");
  });
  it("is off by default and starts at the next write", () => {
    const { run, enc } = boot(["HSET h a 1 b 2"]);
    expect(enc("h")).toBe("listpack");
    run("CONFIG SET hash-min-template-entries 2");
    expect(enc("h")).toBe("listpack");
    run("HSET h a 3");
    expect(enc("h")).toBe("template-listpack");
  });
});

describe("commands", () => {
  it("answers like redis-cli", () => {
    const { run } = boot();
    expect(run('SET user:1 "John"')).toBe("OK");
    expect(run("GET user:1")).toBe('"John"');
    expect(run("GET nope")).toBe("(nil)");
    expect(run("INCR user:1")).toBe("(error) ERR value is not an integer or out of range");
    expect(run("LPUSH user:1 x")).toMatch(/WRONGTYPE/);
    expect(run("SETT a b")).toBe("(error) ERR unknown command 'SETT', with args beginning with: 'a' 'b'");
    expect(run("GET")).toBe("(error) ERR wrong number of arguments for 'get' command");
    expect(run("TYPE user:1")).toBe("string");
    expect(run("DBSIZE")).toBe("(integer) 1");
    expect(run("PING")).toBe("PONG");
    expect(run("INFO")).toMatch(/redis_version/);
  });
  it("expires lazily, and SET clears a TTL", () => {
    const { run, clock, r } = boot(["SET k v EX 10"]);
    expect(run("TTL k")).toBe("(integer) 10");
    clock.t += 10_000;
    expect(run("GET k")).toBe('"v"'); // keyIsExpired is strict: the last millisecond still counts.
    clock.t += 1;
    expect(r.db.has("k")).toBe(true);
    expect(run("GET k")).toBe("(nil)");
    expect(r.db.has("k")).toBe(false);
    run("SET k v EX 10");
    run("SET k w");
    expect(run("TTL k")).toBe("(integer) -1");
  });
  it("aborts EXEC when a watched key changes", () => {
    const { run } = boot(["SET bal 10"]);
    run("WATCH bal");
    run("SET bal 11");
    run("MULTI");
    expect(run("INCR bal")).toBe("QUEUED");
    expect(run("EXEC")).toBe("(nil)");
  });
  it("refuses writes when it can't evict", () => {
    const { run } = boot([], { maxmemory: "300", "maxmemory-policy": "volatile-lru" });
    let last = "";
    for (let i = 0; i < 20; i++) last = run(`SET key:${i} v`);
    expect(last).toMatch(/OOM/);
  });
  it("counts the work of set operations", () => {
    const { r } = boot(["SADD a 1 2 3", `SADD b ${Array.from({ length: 20 }, (_, i) => i).join(" ")}`]);
    const inter = setOp(r, "inter", ["b", "a"]);
    expect(inter.trace.order).toEqual(["a", "b"]);
    expect(inter.trace.probes).toBe(3);
    expect(setOp(r, "union", ["a", "b"]).trace.probes).toBe(23);
    expect(setOp(r, "diff", ["a", "b"]).trace.algorithm).toBe(1);
    expect(setOp(r, "diff", ["b", "a"]).trace.algorithm).toBe(1);
  });
});

describe("protocol", () => {
  it("encodes requests and both reply versions", () => {
    expect(encodeCommand(["GET", "cart"])).toBe("*2\r\n$3\r\nGET\r\n$4\r\ncart\r\n");
    const { r } = boot(["HSET h a 1"]);
    const all = r.exec("HGETALL h").reply;
    expect(encodeReply(all, 2)).toBe("*2\r\n$1\r\na\r\n$1\r\n1\r\n");
    expect(encodeReply(all, 3)).toBe("%1\r\n$1\r\na\r\n$1\r\n1\r\n");
    const nil = r.exec("GET x").reply;
    expect([encodeReply(nil, 2), encodeReply(nil, 3)]).toEqual(["$-1\r\n", "_\r\n"]);
  });
  it("splits quoted arguments", () => {
    expect(splitArgs('SET a "b c" \'d\'')).toEqual(["SET", "a", "b c", "d"]);
    expect(splitArgs('SET a "b')).toBeNull();
    expect(globMatch("user:*", "user:1")).toBe(true);
    expect(globMatch("h[ae]llo", "hillo")).toBe(false);
  });
});

describe("dict", () => {
  it("rehashes one bucket at a time and keeps every key", () => {
    const d = new Dict<number>();
    const events: string[] = [];
    d.onEvent = (t) => events.push(t);
    for (let i = 0; i < 5; i++) d.set(`k${i}`, i);
    expect(d.rehashing).toBe(true);
    expect([d.ht[0].length, d.ht[1].length]).toEqual([4, 8]);
    for (let i = 5; i < 500; i++) d.set(`k${i}`, i);
    for (let i = 0; i < 500; i++) expect(d.find(`k${i}`)?.val).toBe(i);
    expect(d.size).toBe(500);
    for (let i = 0; i < 499; i++) expect(d.delete(`k${i}`)).toBe(true);
    for (let i = 0; i < 200; i++) d.find("k499");
    expect(d.buckets).toBeLessThan(64);
    expect(events.some((e) => /finished/.test(e))).toBe(true);
  });
});

describe("skip list", () => {
  it("keeps order, spans and ranks through random edits", () => {
    const rng = makeRng(99);
    const z = new SkipList(3);
    const model = new Map<string, number>();
    for (let i = 0; i < 3000; i++) {
      const ele = `m${Math.floor(rng() * 300)}`;
      const score = Math.floor(rng() * 100);
      const old = model.get(ele);
      if (old === undefined) z.insert(score, ele);
      else if (rng() < 0.4) {
        expect(z.delete(old, ele)).toBe(true);
        model.delete(ele);
        continue;
      } else z.updateScore(z.toArray().find((n) => n.ele === ele)!, score);
      model.set(ele, score);
    }
    const want = [...model].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).map((x) => x[0]);
    expect(z.toArray().map((n) => n.ele)).toEqual(want);
    want.forEach((e, i) => {
      expect(z.rank(model.get(e)!, e)).toBe(i + 1);
      expect(z.atRank(i + 1)?.ele).toBe(e);
      expect(z.rankFromTail(z.atRank(i + 1)!)).toBe(i + 1);
    });
    expect(z.length).toBe(model.size);
  });
  it("visits far fewer nodes than a plain list", () => {
    const z = new SkipList(1);
    for (let i = 0; i < 4096; i++) z.insert(i, `m${i}`);
    let total = 0;
    for (let i = 0; i < 4096; i += 64) {
      const t: TraceHop[] = [];
      z.rank(i, `m${i}`, t);
      total += t.length;
    }
    expect(total / 64).toBeLessThan(80);
  });
});

describe("B+ tree", () => {
  const check = (t: ZTree) => {
    const flat = t.toArray();
    expect(flat).toHaveLength(t.length);
    const walk = (n: ZNode): void => {
      if (n.leaf) {
        expect(n.items.length).toBeGreaterThan(0);
        expect(n.items.length).toBeLessThanOrEqual(t.leafMax);
        return;
      }
      expect(n.kids.length).toBeLessThanOrEqual(t.innerMax);
      n.kids.forEach((k, i) => {
        expect(k.parent).toBe(n);
        expect(n.counts[i]).toBe(size(k));
        walk(k);
      });
      expect(n.maxes).toEqual(n.kids.map((k) => { let x = k; while (!x.leaf) x = x.kids[x.kids.length - 1]; return x.items[x.items.length - 1].score; }));
    };
    if (t.root) walk(t.root);
    for (const l of t.leaves()) for (const i of l.items) expect(t.leafOf(i.ele)).toBe(l);
  };
  it("keeps order, counts, ranks and the index through random edits", () => {
    for (const leafMax of [4, 8, 96]) {
      const rng = makeRng(leafMax);
      const t = new ZTree({ leafMax, innerMax: 4 });
      const model = new Map<string, number>();
      for (let i = 0; i < 2500; i++) {
        const ele = `m${Math.floor(rng() * 400)}`;
        const score = Math.floor(rng() * 200) - 50;
        if (!model.has(ele)) t.insert(score, ele);
        else if (rng() < (i < 1500 ? 0.3 : 0.8)) {
          expect(t.delete(ele)).toBe(true);
          model.delete(ele);
          continue;
        } else t.update(ele, score);
        model.set(ele, score);
        if (i % 250 === 0) check(t);
      }
      check(t);
      const want = [...model].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
      expect(t.toArray().map((x) => [x.ele, x.score])).toEqual(want);
      want.forEach(([e], i) => {
        expect(t.rank(e)).toBe(i);
        const at = t.atRank(i)!;
        expect(at.leaf.items[at.pos].ele).toBe(e);
      });
      for (const min of [-60, -50, 0, 17, 149, 150]) for (const ex of [false, true]) {
        const at = t.seekScore(min, ex);
        expect(at?.leaf.items[at.pos].ele).toBe(want.find(([, s]) => (ex ? s > min : s >= min))?.[0]);
      }
      for (const [e] of want) t.delete(e);
      expect([t.root, t.length]).toEqual([null, 0]);
    }
  });
  it("leaves full pages behind when members arrive in order", () => {
    const t = new ZTree();
    for (let i = 0; i < 960; i++) t.insert(i, `member:${i}`);
    expect(t.leaves().map((l) => l.items.length)).toEqual(Array(10).fill(96));
    const back = new ZTree();
    for (let i = 960; i > 0; i--) back.insert(i, `member:${i}`);
    expect(back.leaves().every((l) => l.items.length === 96)).toBe(true);
  });
  it("splits a full page in the middle and joins neighbours that fit one page", () => {
    const t = new ZTree({ leafMax: 4 });
    for (const s of [10, 20, 30, 40, 50]) t.insert(s, `m${s}`);
    expect(t.leaves().map((l) => l.items.length)).toEqual([4, 1]);
    t.insert(25, "m25");
    expect(t.leaves().map((l) => l.items.map((i) => i.score))).toEqual([[10, 20, 25], [30, 40], [50]]);
    t.delete("m20");
    // Two members or fewer: joins the previous page first, then the next.
    expect(t.leaves().map((l) => l.items.map((i) => i.score))).toEqual([[10, 25, 30, 40], [50]]);
  });
  it("packs scores as differences from one base", () => {
    expect([-2, -1, 0, 1, 2].map(ordered).every((v, i, a) => i === 0 || v > a[i - 1])).toBe(true);
    expect(scoreEncoding([7, 7, 7]).bits).toBe(0);
    // 0 to 95 as doubles, compared with 96 raw scores of 8 bytes.
    expect(scoreEncoding(Array.from({ length: 96 }, (_, i) => 1000 + i)).bits).toBeLessThan(8);
    expect(leafRequest([{ ele: "ab", score: 1 }])).toBe(56 + 3 + 3);
    expect([0, 1, 28, 29, 56, 57].map(indexBuckets)).toEqual([4, 4, 4, 8, 8, 16]);
  });
  it("needs far less memory than a skip list", () => {
    const line = Array.from({ length: 2000 }, (_, i) => `${i * 3} user:${i}`).join(" ");
    const bytes = (skiplist: boolean) => {
      const r = new MiniRedis({ skiplist });
      r.exec(`ZADD z ${line}`);
      return r.keyMemory(r.db.get("z")!);
    };
    expect(bytes(false)).toBeLessThan(bytes(true) / 2);
  });
});
