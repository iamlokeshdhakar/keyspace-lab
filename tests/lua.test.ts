/** The Lua interpreter and EVAL, compared with answers recorded from a real Redis 7.0.15. */
import { describe, expect, it } from "vitest";
import parity from "@/engine/lua/parity-7.0.15.json";
import { ScriptEngine } from "@/engine/lua/script";
import { sha1hex } from "@/engine/lua/sha1";
import { MiniRedis } from "@/engine/redis";
import { encodeReply, formatReply } from "@/engine/reply";
import { evenRanges, ownerOf } from "@/sims/cluster";

describe("the Lua interpreter and EVAL", () => {
  it("answers byte for byte like a real 7.0.15", () => {
    const e = new ScriptEngine(new MiniRedis({ profile: "7.0" }));
    const recorded = parity as [string[], string][];
    expect(recorded.length).toBeGreaterThan(250);
    const wrong = recorded.map(([argv, want]) => ({ argv, want, got: encodeReply(e.call(argv).reply) })).filter((x) => x.got !== x.want);
    expect(wrong).toEqual([]);
  });
  it("hashes like SHA1", () => {
    expect(sha1hex("abc")).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
    expect(sha1hex("")).toBe("da39a3ee5e6b4b0d3255bfef95601890afd80709");
  });
  const fresh = (max?: number) => new ScriptEngine(new MiniRedis({ now: () => 1e12 }), max);
  const say = (e: ScriptEngine, ...argv: string[]) => formatReply(e.call(argv).reply);
  it("replicates effects, not the script, and keeps what ran before an error", () => {
    const e = fresh();
    const r = e.call(["EVAL", "redis.call('SET', KEYS[1], 1) redis.call('EXPIRE', KEYS[1], 60) return redis.call('GET', KEYS[1])", "1", "k"]);
    expect(r.effects.map((x) => x[0].toUpperCase())).toEqual(["MULTI", "SET", expect.stringMatching(/EXPIRE/), "EXEC"]);
    const half = e.call(["EVAL", "redis.call('SET', 'a', 'x') redis.call('INCR', 'a') redis.call('SET', 'a', 'y')", "0"]);
    expect(half.reply.t).toBe("error");
    expect(say(e, "EVAL", "return redis.call('GET', 'a')", "0")).toBe('"x"');
  });
  it("keeps libraries over a restart, and forgets cached scripts", () => {
    const e = fresh();
    const { sha } = e.call(["EVAL", "return 1", "0"]);
    e.call(["FUNCTION", "LOAD", "#!lua name=l\nredis.register_function('f', function() return 7 end)"]);
    expect(say(e, "EVALSHA", sha as string, "0")).toBe("(integer) 1");
    e.restart();
    expect(say(e, "EVALSHA", sha as string, "0")).toContain("NOSCRIPT");
    expect(say(e, "FCALL", "f", "0")).toBe("(integer) 7");
  });
  it("calls an endless script busy, and knows whether it wrote", () => {
    const e = fresh(5000);
    expect(e.call(["EVAL", "while true do end", "0"]).busy).toMatchObject({ wrote: false });
    expect(e.call(["EVAL", "redis.call('SET', 'a', 1) while true do end", "0"]).busy).toMatchObject({ wrote: true });
  });
  it("applies the rules of a cluster and of a read-only replica", () => {
    const e = fresh();
    const ranges = evenRanges(["A", "B", "C"]);
    const on = (me: string) => e.configure({ cluster: { me, owner: (s) => ownerOf(ranges, s) ?? "A" }, replica: false });
    const home = ["A", "B", "C"].find((n) => (on(n), !say(e, "EVAL", "return 1", "1", "{u7}:cart").includes("MOVED"))) as string;
    on(home);
    expect(say(e, "EVAL", "return 1", "2", "{u7}:cart", "{u7}:total")).toBe("(integer) 1");
    expect(say(e, "EVAL", "return 1", "2", "cart:7", "total:7")).toContain("CROSSSLOT");
    expect(say(e, "EVAL", "#!lua flags=no-cluster\nreturn 1", "0")).toContain("no-cluster");
    e.configure({ cluster: null, replica: true });
    expect(say(e, "EVAL", "return 1", "0")).toBe("(integer) 1");
    expect(say(e, "EVAL", "return redis.call('SET', 'a', 1)", "0")).toContain("READONLY");
    expect(say(e, "EVAL", "#!lua\nreturn 1", "0")).toContain("READONLY");
    expect(say(e, "EVAL", "#!lua flags=no-writes\nreturn 1", "0")).toBe("(integer) 1");
  });
});
