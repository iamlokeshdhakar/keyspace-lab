/**
 * Compares the simulator with a real Redis server, command by command.
 *
 *   npm run verify:redis                 uses redis-server from your PATH
 *   npm run verify:redis -- /path/to/redis-server
 *
 * It starts its own throwaway server on a free port with persistence off, and never connects
 * to a Redis you already have running.
 */
import { spawn, execFileSync } from "node:child_process";
import net from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";

const bin = process.argv[2] ?? "redis-server";
let version;
try {
  version = /v=(\d+\.\d+\.\d+)/.exec(execFileSync(bin, ["--version"], { encoding: "utf8" }))[1];
} catch {
  console.error(`Couldn't run ${bin}. Install Redis or pass the path to redis-server.`);
  process.exit(2);
}
const dir = mkdtempSync(join(tmpdir(), "keyspace-"));
await build({
  stdin: { contents: `export * from "./src/engine/redis"; export * from "./src/engine/reply"; export * from "./src/engine/util"; export { SCRIPTS } from "./src/data/limiter-scripts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true, format: "esm", outfile: join(dir, "engine.mjs"), logLevel: "error",
});
const { MiniRedis, SCRIPTS, encodeCommand, encodeReply, makeRng } = await import(join(dir, "engine.mjs"));

const port = await new Promise((ok) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); });
});
const server = spawn(bin, ["--port", String(port), "--bind", "127.0.0.1", "--save", "", "--appendonly", "no", "--dir", dir], { stdio: "ignore" });
const cleanup = () => { server.kill(); rmSync(dir, { recursive: true, force: true }); };
process.on("exit", cleanup);

const sock = await (async () => {
  for (let i = 0; i < 50; i++) {
    try {
      return await new Promise((ok, no) => { const c = net.connect(port, "127.0.0.1", () => ok(c)); c.on("error", no); });
    } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error("server did not start");
})();
sock.setEncoding("latin1");
let buf = "";
let wake = null;
sock.on("data", (d) => { buf += d; wake?.(); });
/** Length of one complete RESP2 value at position i, or -1. */
function end(i) {
  const nl = buf.indexOf("\r\n", i);
  if (nl === -1) return -1;
  const n = Number(buf.slice(i + 1, nl));
  if ("+-:".includes(buf[i])) return nl + 2;
  if (buf[i] === "$") return n < 0 ? nl + 2 : buf.length >= nl + 2 + n + 2 ? nl + 2 + n + 2 : -1;
  let p = nl + 2;
  for (let k = 0; k < n; k++) { p = end(p); if (p === -1) return -1; }
  return p;
}
async function real(argv) {
  sock.write(encodeCommand(argv), "latin1");
  while (true) {
    const e = buf.length ? end(0) : -1;
    if (e !== -1) { const r = buf.slice(0, e); buf = buf.slice(e); return r; }
    await new Promise((r) => (wake = r));
  }
}

const [maj, min] = version.split(".").map(Number);
const profile = maj < 7 || (maj === 7 && min < 2) ? "7.0" : "8.12";
const exactEmbstr = profile === "7.0" || maj > 8 || (maj === 8 && min >= 4);
const sim = new MiniRedis({ profile });
const UNORDERED = new Set(["hgetall", "hkeys", "hvals", "smembers", "sinter", "sunion", "sdiff", "keys", "config"]);
const norm = (name, s) => {
  if (!UNORDERED.has(name) || s[0] !== "*") return s;
  const items = s.split("\r\n").slice(1).filter((x) => !x.startsWith("$"));
  return items.sort().join("|");
};
// Older servers phrase a few messages differently. Compare the error code and the first words.
// Before 7.2 scores were printed with 17 significant digits (0.10000000000000001). Newer servers print 0.1.
const oldFloats = (s) => (profile === "7.0" ? s.replace(/\$\d+\r\n(-?\d+\.\d{16,})/g, (_, x) => `$${String(Number(x)).length}\r\n${Number(x)}`) : s);
const errNorm = (s) => (s[0] === "-" ? s.replace(/, with args beginning with.*/s, "").replace(/\r\n$/, "").trim() : s);

let checks = 0;
const bad = [];
async function check(argv) {
  const a = await real(argv);
  const b = encodeReply(sim.call(argv).reply, 2);
  const n = argv[0].toLowerCase();
  checks++;
  if (norm(n, errNorm(oldFloats(a))) !== norm(n, errNorm(b))) bad.push({ argv: argv.map((x) => (x.length > 30 ? x.slice(0, 27) + "..." : x)).join(" "), real: a.slice(0, 160), sim: b.slice(0, 160) });
}

const rng = makeRng(2024);
const pick = (xs) => xs[Math.floor(rng() * xs.length)];
const int = (lo, hi) => String(lo + Math.floor(rng() * (hi - lo + 1)));
const keys = ["k1", "k2", "user:1", "a-rather-long-key-name-for-testing:1001"];
const word = () => pick(["a", "b", "c", "10", "-7", "300", "70000", "5000000000", "3.5", "hello world", "x".repeat(30), "y".repeat(44), "z".repeat(45), "w".repeat(65), "", "007", " 5"]);
const m = () => pick(["m1", "m2", "m3", "1", "2", "3", "99", "40000", "9999999999", "q".repeat(64), "q".repeat(65)]);
const f = () => pick(["f1", "f2", "f3", "n", "1"]);
const sc = () => pick(["1", "2", "2", "3.5", "-1", "0", "inf", "-inf", "1e3", "0.1", "abc"]);
const cmds = [
  () => ["SET", pick(keys), word()], () => ["SET", pick(keys), word(), pick(["NX", "XX", "GET", "KEEPTTL", "BAD"])], () => ["SET", pick(keys), word(), "EX", pick(["100", "0", "x"])],
  () => ["GET", pick(keys)], () => ["GETDEL", pick(keys)], () => ["GETSET", pick(keys), word()], () => ["SETNX", pick(keys), word()], () => ["SETEX", pick(keys), pick(["100", "-1"]), word()],
  () => ["APPEND", pick(keys), word()], () => ["STRLEN", pick(keys)], () => ["GETRANGE", pick(keys), int(-6, 6), int(-6, 6)], () => ["SETRANGE", pick(keys), int(-1, 12), word()],
  () => ["INCR", pick(keys)], () => ["DECRBY", pick(keys), int(-9, 9)], () => ["INCRBY", pick(keys), pick(["5", "900719925474", "z"])], () => ["INCRBYFLOAT", pick(keys), pick(["0.5", "2", "1e2", "z"])],
  () => ["MSET", pick(keys), word(), pick(keys), word()], () => ["MGET", ...keys], () => ["DEL", pick(keys), pick(keys)], () => ["EXISTS", ...keys, "k1"], () => ["TYPE", pick(keys)],
  () => ["OBJECT", "ENCODING", pick(keys)], () => ["OBJECT", "ENCODING", pick(keys)], () => ["OBJECT", "REFCOUNT", pick(keys)], () => ["TTL", pick(keys)], () => ["EXPIRE", pick(keys), pick(["100", "200", "300"]), ...pick([[], ["NX"], ["XX"], ["GT"], ["ZZ"]])], () => ["EXPIRE", pick(keys), "-5"], () => ["PERSIST", pick(keys)],
  () => ["RENAME", pick(keys), pick(keys)], () => ["DBSIZE"], () => ["KEYS", pick(["*", "k?", "user*", "k[1-1]", "k[^1]"])],
  () => ["LPUSH", pick(keys), word(), word()], () => ["RPUSH", pick(keys), word()], () => ["RPUSHX", pick(keys), word()], () => ["LPOP", pick(keys)], () => ["RPOP", pick(keys), int(-1, 3)], () => ["LLEN", pick(keys)], () => ["LRANGE", pick(keys), int(-5, 5), int(-5, 5)],
  () => ["LINDEX", pick(keys), int(-4, 4)], () => ["LSET", pick(keys), int(-4, 4), word()], () => ["LINSERT", pick(keys), pick(["BEFORE", "AFTER", "UP"]), word(), word()], () => ["LREM", pick(keys), int(-2, 2), word()], () => ["LTRIM", pick(keys), int(-4, 2), int(-3, 4)], () => ["LMOVE", pick(keys), pick(keys), pick(["LEFT", "RIGHT"]), pick(["LEFT", "RIGHT"])],
  () => ["HSET", pick(keys), f(), word(), f(), word()], () => ["HSETNX", pick(keys), f(), word()], () => ["HGET", pick(keys), f()], () => ["HMGET", pick(keys), f(), f()], () => ["HGETALL", pick(keys)], () => ["HDEL", pick(keys), f(), f()], () => ["HLEN", pick(keys)], () => ["HEXISTS", pick(keys), f()], () => ["HINCRBY", pick(keys), f(), pick(["3", "-1", "q"])], () => ["HSTRLEN", pick(keys), f()], () => ["HKEYS", pick(keys)],
  () => ["SADD", pick(keys), m(), m()], () => ["SREM", pick(keys), m()], () => ["SISMEMBER", pick(keys), m()], () => ["SMISMEMBER", pick(keys), m(), m()], () => ["SMEMBERS", pick(keys)], () => ["SCARD", pick(keys)], () => ["SMOVE", pick(keys), pick(keys), m()], () => ["SINTER", pick(keys), pick(keys)], () => ["SUNION", pick(keys), pick(keys)], () => ["SDIFF", pick(keys), pick(keys), pick(keys)], () => ["SINTERSTORE", pick(keys), pick(keys), pick(keys)], () => ["SUNIONSTORE", pick(keys), pick(keys), pick(keys)],
  () => ["ZADD", pick(keys), ...pick([[], ["NX"], ["XX"], ["GT"], ["LT", "CH"], ["CH"], ["NX", "XX"]]), sc(), m(), sc(), m()], () => ["ZADD", pick(keys), "INCR", sc(), m()], () => ["ZINCRBY", pick(keys), sc(), m()], () => ["ZSCORE", pick(keys), m()], () => ["ZMSCORE", pick(keys), m(), m()], () => ["ZCARD", pick(keys)], () => ["ZRANK", pick(keys), m()], () => ["ZREVRANK", pick(keys), m()], () => ["ZREM", pick(keys), m()],
  () => ["ZRANGE", pick(keys), int(-4, 4), int(-4, 4), ...pick([[], ["REV"], ["WITHSCORES"], ["LIMIT", "0", "1"]])], () => ["ZRANGE", pick(keys), pick(["-inf", "(1", "0"]), pick(["+inf", "(3.5", "2"]), "BYSCORE", ...pick([[], ["LIMIT", "1", "2"], ["WITHSCORES"]])], () => ["ZREVRANGE", pick(keys), "0", "-1", "WITHSCORES"], () => ["ZRANGEBYSCORE", pick(keys), "(0", "5"], () => ["ZCOUNT", pick(keys), "-inf", "2"], () => ["ZPOPMIN", pick(keys)], () => ["ZPOPMAX", pick(keys), "2"], () => ["ZREMRANGEBYSCORE", pick(keys), "-1", "1"], () => ["ZREMRANGEBYRANK", pick(keys), "0", "0"],
  () => ["GET"], () => ["NOSUCH", "x"], () => ["PING"], () => ["ECHO", word()],
  () => ["CONFIG", "GET", "hash-max-listpack-*"], () => ["UNLINK", pick(keys)],
];
/** Multi-command scripts where order matters, plus the encoding thresholds. */
const scripts = [];
const seq = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
const enc = (k) => ["OBJECT", "ENCODING", k];
scripts.push([["FLUSHALL"], ["HSET", "h", ...seq(512, (i) => [`f${i}`, "v"]).flat()], enc("h"), ["HSET", "h", "one-more", "v"], enc("h"), ["HDEL", "h", "one-more", "f1", "f2"], enc("h")]);
scripts.push([["FLUSHALL"], ["HSET", "h", "f", "x".repeat(64)], enc("h"), ["HSET", "h", "f", "x".repeat(65)], enc("h")]);
scripts.push([["FLUSHALL"], ["SADD", "s", ...seq(512, String)], enc("s"), ["SADD", "s", "512"], enc("s")]);
scripts.push([["FLUSHALL"], ["SADD", "s", "1", "2"], enc("s"), ["SADD", "s", "three"], enc("s"), ["SREM", "s", "three"], enc("s")]);
scripts.push([["FLUSHALL"], ["SADD", "s", ...seq(128, (i) => `m${i}`)], enc("s"), ["SADD", "s", "m128"], enc("s")]);
scripts.push([["FLUSHALL"], ["ZADD", "z", ...seq(128, (i) => [String(i), `m${i}`]).flat()], enc("z"), ["ZADD", "z", "500", "m500"], enc("z"), ["ZRANK", "z", "m77"], ["ZRANGE", "z", "10", "14"], ["ZREM", "z", "m500"], enc("z")]);
scripts.push([["FLUSHALL"], ["RPUSH", "l", ...seq(400, (i) => `item-${i}-${"p".repeat(30)}`)], enc("l"), ["LTRIM", "l", "0", "5"], enc("l"), ["LRANGE", "l", "0", "-1"]]);
scripts.push([["FLUSHALL"], ...[20, 40, 41, 42, 44, 45].flatMap((n) => [["SET", "k", "v".repeat(n)], enc("k")]), ["SET", "k", "12"], enc("k"), ["APPEND", "k", "3"], enc("k"), ["INCR", "k"], enc("k"), ["SET", "k", "9223372036854775807"], enc("k"), ["INCR", "k"], ["SET", "k", "9223372036854775808"], enc("k")]);
scripts.push([["FLUSHALL"], ["MULTI"], ["SET", "a", "1"], ["LPUSH", "a", "x"], ["INCR", "a"], ["EXEC"], ["GET", "a"], ["EXEC"], ["MULTI"], ["NOPE"], ["EXEC"], ["WATCH", "a"], ["INCR", "a"], ["MULTI"], ["GET", "a"], ["EXEC"], ["MULTI"], ["MULTI"], ["DISCARD"], ["DISCARD"]]);
// Expiry inside a value: exactly on a 7.0 server, "unknown command" is the right answer. Newer ones must agree on every reply.
scripts.push([
  ["FLUSHALL"], ["HSET", "h", "a", "1", "b", "2", "c", "3"], ["HEXPIRE", "h", "100", "FIELDS", "2", "a", "x"], enc("h"), ["HTTL", "h", "FIELDS", "3", "a", "b", "x"], ["HEXPIRE", "h", "50", "GT", "FIELDS", "2", "a", "b"], ["HEXPIRE", "h", "50", "LT", "FIELDS", "2", "a", "b"],
  ["HEXPIRE", "h", "50", "NX", "XX", "FIELDS", "1", "a"], ["HEXPIRE", "h", "-1", "FIELDS", "1", "a"], ["HEXPIRE", "h", "0", "FIELDS", "1", "c"], ["HPERSIST", "h", "FIELDS", "2", "a", "x"], enc("h"), ["HEXPIRE", "h", "10", "FIELDS", "3", "a"], ["HTTL", "h", "FIELD", "1", "a"], ["CONFIG", "GET", "hash-m*-template-entries"],
  ["SADD", "s", "1", "2", "3"], ["SEXPIRE", "s", "100", "MEMBERS", "2", "1", "9"], enc("s"), ["STTL", "s", "MEMBERS", "3", "1", "2", "9"], ["SPERSIST", "s", "MEMBERS", "2", "1", "2"], ["SADDEX", "s", "MNX", "EX", "10", "MEMBERS", "2", "1", "7"], ["SADDEX", "s", "EX", "10", "MEMBERS", "1", "7"], ["SCARD", "s"],
].filter((c) => profile === "7.0" || maj * 100 + min >= (/^(S.*(EXPIRE|TTL|PERSIST)|SADDEX)$/.test(c[0]) ? 812 : 804)));
for (const s of scripts) for (const c of s) await check(c);

const rounds = Number(process.env.ROUNDS ?? 20000);
await check(["FLUSHALL"]);
for (let i = 0; i < rounds; i++) {
  await check(pick(cmds)());
  if (i % 400 === 399) await check(["FLUSHALL"]);
}

// The rate limiter project's scripts, on the real server: how many of limit + 5 quick requests pass?
const LIMIT = 10;
const limiter = {
  fixed: { keys: ["rl:{u}:1"], extra: () => [], want: LIMIT },
  log: { keys: ["rl:{u}"], extra: (i) => [`req-${i}`], want: LIMIT },
  // The previous window had 8 requests and half of it is still in view: 10 - 4 = 6 left.
  counter: { keys: ["rl:{u}:2", "rl:{u}:1"], extra: () => ["30000"], want: LIMIT - 4, setup: ["SET", "rl:{u}:1", "8"] },
  bucket: { keys: ["rl:{u}"], extra: () => [], want: LIMIT },
};
for (const [name, l] of Object.entries(limiter)) {
  await real(["FLUSHALL"]);
  if (l.setup) await real(l.setup);
  let passed = 0;
  for (let i = 0; i < LIMIT + 5; i++) {
    const r = await real(["EVAL", SCRIPTS[name].script, String(l.keys.length), ...l.keys, String(LIMIT), "60000", ...l.extra(i)]);
    if (r === ":1\r\n") passed++;
    else if (r !== ":0\r\n") bad.push({ argv: `limiter ${name}`, real: r, sim: "" });
  }
  const ttl = Number((await real(["PTTL", l.keys[0]])).slice(1));
  if (passed !== l.want || ttl <= 0) bad.push({ argv: `limiter ${name}`, real: `${passed} passed, PTTL ${ttl}`, sim: `${l.want} passed` });
  console.log(`Limiter script "${name}": ${passed} of ${LIMIT + 5} allowed, expires in ${ttl} ms.`);
}
sock.destroy();
const embOnly = !exactEmbstr;
console.log(`Real server: Redis ${version}. Simulator profile: ${profile}.${embOnly ? " (8.2 counts the expiry in the embstr limit, so small differences there are expected.)" : ""}`);
console.log(`${checks} commands compared, ${bad.length} differences.`);
const seen = new Set();
for (const b of bad) {
  const k = b.argv.split(" ")[0] + b.real.slice(0, 20) + b.sim.slice(0, 20);
  if (seen.has(k) || seen.size >= 25) continue;
  seen.add(k);
  console.log(`\n> ${b.argv}\n  real ${JSON.stringify(b.real)}\n  sim  ${JSON.stringify(b.sim)}`);
}
process.exit(bad.length ? 1 : 0);
