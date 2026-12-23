/**
 * Compares the bitmap, HyperLogLog, geo and stream commands of the simulator with a real Redis server.
 *
 *   node scripts/verify-ext.mjs                          uses redis-server from your PATH
 *   node scripts/verify-ext.mjs /path/to/redis-server
 *   ROUNDS=50000 SEED=7 node scripts/verify-ext.mjs      longer, or another sequence
 *
 * It starts its own throwaway server on a free port with persistence off, and never connects to a
 * Redis you already have running. scripts/verify-redis.mjs covers the other commands.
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
const dir = mkdtempSync(join(tmpdir(), "keyspace-ext-"));
await build({
  stdin: { contents: `export * from "./src/engine/redis"; export * from "./src/engine/reply"; export * from "./src/engine/util"; export { patLen } from "./src/engine/ext/hll";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true, format: "esm", outfile: join(dir, "engine.mjs"), logLevel: "error",
});
const { MiniRedis, encodeCommand, encodeReply, makeRng, patLen } = await import(join(dir, "engine.mjs"));

const port = await new Promise((ok) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); });
});
const server = spawn(bin, ["--port", String(port), "--bind", "127.0.0.1", "--save", "", "--appendonly", "no", "--dir", dir], { stdio: "ignore" });
process.on("exit", () => { server.kill(); rmSync(dir, { recursive: true, force: true }); });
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

/** One RESP2 value from position i as [value, next position], or null while it is incomplete. */
function parse(s, i) {
  const nl = s.indexOf("\r\n", i);
  if (nl === -1) return null;
  const line = s.slice(i + 1, nl);
  if (s[i] === "+") return [`+${line}`, nl + 2];
  if (s[i] === "-") return [`-${line}`, nl + 2];
  if (s[i] === ":") return [{ int: line }, nl + 2];
  const n = Number(line);
  if (n < 0) return [s[i] === "$" ? "(nil)" : "(nil array)", nl + 2];
  if (s[i] === "$") return s.length >= nl + 4 + n ? [`"${s.slice(nl + 2, nl + 2 + n)}`, nl + 4 + n] : null;
  const out = [];
  let p = nl + 2;
  for (let k = 0; k < n; k++) {
    const r = parse(s, p);
    if (!r) return null;
    out.push(r[0]);
    p = r[1];
  }
  return [out, p];
}
async function real(argv) {
  sock.write(encodeCommand(argv), "latin1");
  while (true) {
    const r = buf.length ? parse(buf, 0) : null;
    if (r) { buf = buf.slice(r[1]); return r[0]; }
    await new Promise((r) => (wake = r));
  }
}

const [maj, min] = version.split(".").map(Number);
const probe = new MiniRedis();
const profile = maj < 7 || (maj === 7 && min < 2) ? "7.0" : probe.profile;
let now = Date.now();
const sim = new MiniRedis({ profile, now: () => now });

/** Clock readings differ by a few milliseconds, and distances kept as scores in the last binary digit. */
function norm(argv, v) {
  const n = argv[0].toUpperCase();
  const walk = (x, key) => {
    if (Array.isArray(x)) {
      if (n === "XPENDING" && x.length === 4 && x[2]?.int !== undefined && argv.length > 3) return [x[0], x[1], "ms", walk(x[3])];
      return x.map((y, i) => walk(y, typeof x[i - 1] === "string" ? x[i - 1] : ""));
    }
    if (x?.int !== undefined) return n === "XINFO" && (/^"(idle|inactive|seen-time|active-time)$/.test(key ?? "") || Number(x.int) > 1e12) ? "ms" : x.int;
    if (n === "ZRANGE" && /^"\d+\.\d{6,}/.test(x)) return Number(x.slice(1)).toPrecision(12);
    return x;
  };
  return JSON.stringify(walk(v));
}
let checks = 0;
let last = [];
sock.on("close", () => { if (last.length) { console.error(`The server went away during: ${last.join(" ").slice(0, 300)}`); process.exit(3); } });
const bad = [];
const per = {};
async function check(argv) {
  last = argv;
  const a = await real(argv);
  now = Date.now();
  // With an ID made from the clock, the simulator gets the millisecond the server used.
  if (/^xadd$/i.test(argv[0]) && /^"\d+-\d+$/.test(a)) {
    const ms = Number(a.slice(1).split("-")[0]);
    if (ms > 1e12) now = ms;
  }
  const b = parse(encodeReply(sim.call(argv).reply, 2), 0)[0];
  checks++;
  per[argv[0].toUpperCase()] = (per[argv[0].toUpperCase()] ?? 0) + 1;
  if (norm(argv, a) !== norm(argv, b)) bad.push({ argv: argv.map((x) => (x.length > 30 ? `${x.slice(0, 27)}...` : x)).join(" ").slice(0, 400), real: norm(argv, a).slice(0, 300), sim: norm(argv, b).slice(0, 300) });
  return a;
}

const rng = makeRng(Number(process.env.SEED ?? 2024));
const pick = (xs) => xs[Math.floor(rng() * xs.length)];
const int = (lo, hi) => String(lo + Math.floor(rng() * (hi - lo + 1)));
const maybe = (p, ...xs) => (rng() < p ? xs : []);
const seq = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));

const bk = () => pick(["b1", "b2", "b3", "b1", "num", "lst"]);
const off = () => pick([int(0, 40), int(0, 40), int(0, 300), int(0, 3000), "-1", "4294967296", "4294967295x", "07"]);
const ty = () => pick(["u1", "u4", "u8", "i8", "i5", "u13", "i16", "u32", "i64", "u63", "i1", "u64", "i65", "x8", "u0", "I8"]);
const amt = () => pick([int(-300, 300), int(-9, 9), "9223372036854775807", "-9223372036854775808", "70000", "zz"]);
const at = () => pick([int(0, 60), `#${int(0, 9)}`, "#-1", "-3"]);
const fieldOp = () => pick([() => ["GET", ty(), at()], () => ["SET", ty(), at(), amt()], () => ["INCRBY", ty(), at(), amt()], () => ["OVERFLOW", pick(["WRAP", "SAT", "FAIL", "sat", "NO"]), "INCRBY", ty(), at(), amt()]])();
const bitmaps = [
  () => ["SETBIT", bk(), pick([int(0, 60), int(0, 900)]), pick(["1", "1", "1", "0"])], () => ["SETBIT", bk(), int(0, 60), "1"], () => ["SETBIT", bk(), off(), pick(["1", "0", "2", "x"])].map((x) => (x === "4294967295x" ? "4294967296" : x)),
  () => ["GETBIT", bk(), off()], () => ["BITCOUNT", bk()], () => ["BITCOUNT", bk(), int(-9, 9), int(-9, 9), ...maybe(0.5, pick(["BIT", "BYTE", "bit", "NIB"]))], () => ["BITCOUNT", bk(), int(-90, 90), int(-90, 90), "BIT"], () => ["BITCOUNT", bk(), "1"],
  () => ["BITPOS", bk(), pick(["0", "1", "1", "2", "q"])], () => ["BITPOS", bk(), pick(["0", "1"]), int(-9, 9)], () => ["BITPOS", bk(), pick(["0", "1"]), int(-90, 90), int(-90, 90), pick(["BIT", "BIT", "BYTE", "NIB"])], () => ["BITPOS", bk(), pick(["0", "1"]), int(-9, 9), int(-9, 9)],
  () => ["BITOP", pick(["AND", "OR", "XOR", "or", "NAND"]), pick(["b1", "b2", "b3", "dst"]), bk(), bk(), ...maybe(0.3, bk())], () => ["BITOP", "NOT", pick(["dst", "b2"]), bk(), ...maybe(0.1, bk())],
  () => ["BITFIELD", bk(), ...seq(1 + Math.floor(rng() * 3), fieldOp).flat()], () => ["BITFIELD", bk(), ...fieldOp()], () => ["BITFIELD_RO", bk(), ...pick([() => ["GET", ty(), at()], fieldOp])()], () => ["BITFIELD", bk()],
  ...seq(3, () => () => ["SET", bk(), "\xff".repeat(Math.floor(rng() * 5)) + pick(["", "", "\xfe", "\x7f", "\x00\x01"])]), ...seq(3, () => () => ["BITPOS", bk(), "0", int(-3, 5), ...maybe(0.8, int(-3, 6), ...maybe(0.3, "BYTE"))]), () => ["BITPOS", bk(), "0", int(0, 40), int(0, 48), "BIT"],
  () => ["GET", bk()], () => ["STRLEN", bk()], () => ["OBJECT", "ENCODING", bk()], () => ["SET", bk(), pick(["12345", "abc", "\xff\xff\xff\xff", "\xff\xf0\x00", ""])], () => ["APPEND", bk(), pick(["a", "\xff"])], () => ["DEL", bk()], () => ["SETBIT", "b1"], () => ["SET", "num", int(0, 99999)], () => ["RPUSH", "lst", "x"],
];
// Elements that all land in the first 40 registers, so that sparse runs split and merge all the time.
const near = [];
for (let i = 0; near.length < 600; i++) if (patLen(`n${i}`).index < 40) near.push(`n${i}`);
const hk = () => pick(["h1", "h2", "h3", "h1", "h2", "str", "lst"]);
const els = () => seq(Math.floor(rng() ** 3 * 200), () => pick([() => int(0, 5000), () => `user:${int(0, 3000)}`, () => "x".repeat(Math.floor(rng() * 40)), () => String.fromCharCode(...seq(9, () => Math.floor(rng() * 256)))])());
const hlls = [
  () => ["PFADD", hk(), ...els()], () => ["PFADD", hk(), ...els()], () => ["PFADD", hk(), ...els()], () => ["PFCOUNT", hk()], () => ["PFCOUNT", hk()], () => ["PFCOUNT", hk(), hk(), ...maybe(0.3, hk())], () => ["PFMERGE", hk(), hk(), ...maybe(0.5, hk())], () => ["PFMERGE", pick(["h1", "h4"])],
  ...seq(5, () => () => ["PFADD", hk(), pick(near), ...maybe(0.5, pick(near), pick(near))]), () => ["CONFIG", "SET", "hll-sparse-max-bytes", pick(["30", "44", "3000", "3000", "3000"])],
  ...seq(3, () => () => ["GET", hk()]), () => ["STRLEN", hk()], () => ["OBJECT", "ENCODING", hk()], () => ["SET", "str", pick(["HYLL", "hello", "42", `HYLL\x01${"\0".repeat(11)}\x7f\xff`, `HYLL\x00${"\0".repeat(20)}`, `HYLL\x01${"\0".repeat(11)}\x7f\xfe`])], () => ["RPUSH", "lst", "x"], () => ["PFCOUNT"], () => ["DEL", pick(["h1", "h2", "h3", "str"])],
];
const gk = () => pick(["g1", "g1", "g1", "g2", "str"]);
const who = () => `p${int(0, 60)}`;
const lon = () => pick([() => String(2.35 + (rng() - 0.5) * 0.2), () => String((rng() - 0.5) * 360), () => String(179.9 + rng() * 0.099), () => int(-181, 181)])();
const lat = () => pick([() => String(48.85 + (rng() - 0.5) * 0.2), () => String((rng() - 0.5) * 170), () => String(84 + rng()), () => String(-70 + rng()), () => int(-86, 86)])();
const u = () => pick(["m", "km", "km", "mi", "ft", "KM", "yd"]);
const shape = () => pick([() => ["BYRADIUS", pick([int(0, 9), int(1, 500), int(500, 30000), "0.5", "-1", "x"]), u()], () => ["BYRADIUS", int(1, 6000), "km"], () => ["BYBOX", int(0, 9000), int(0, 9000), "km"], () => ["BYBOX", pick(["1", "20", "-1", "w"]), pick(["3", "40", "h"]), u()]])();
const origin = () => pick([() => ["FROMMEMBER", who()], () => ["FROMLONLAT", lon(), lat()], () => ["FROMLONLAT", lon(), lat()]])();
const geos = [
  () => ["GEOADD", gk(), ...maybe(0.2, pick(["NX", "XX", "CH", "nx"])), lon(), lat(), who(), ...maybe(0.5, lon(), lat(), who())], () => ["GEOADD", gk(), ...seq(5, () => [lon(), lat(), who()]).flat()], () => ["GEOADD", gk(), "NX", "XX", "1", "1", "a"], () => ["GEOADD", gk(), "1", "2", "a", "4"], () => ["GEOADD", gk(), "x", "2", "a"],
  () => ["GEOPOS", gk(), who(), who()], () => ["GEOPOS", gk()], () => ["GEODIST", gk(), who(), who(), ...maybe(0.6, u())], () => ["GEODIST", gk(), "a", "b", "m", "z"], () => ["GEOHASH", gk(), who(), who()],
  ...seq(4, () => () => ["GEOSEARCH", gk(), ...origin(), ...shape(), pick(["ASC", "DESC"]), ...maybe(0.3, "COUNT", pick(["1", "3", "0", "10"])), ...maybe(0.3, "WITHDIST"), ...maybe(0.3, "WITHCOORD"), ...maybe(0.3, "WITHHASH")]),
  () => ["GEOSEARCH", gk(), ...origin(), ...shape()], () => ["GEOSEARCH", gk(), ...origin(), ...shape(), "COUNT", "3", "ANY"], () => ["GEOSEARCH", gk(), ...pick([[...origin(), "ASC", "ANY"], [...shape(), "ASC", "ASC"], [...origin(), ...origin(), ...shape()], [...origin(), ...shape(), "ANY"], [...origin(), ...shape(), "STOREDIST"]])],
  () => ["GEOSEARCHSTORE", pick(["g2", "g3"]), gk(), ...origin(), ...shape(), ...maybe(0.4, "COUNT", "4"), ...maybe(0.4, "STOREDIST"), ...maybe(0.05, "WITHDIST")], () => ["ZRANGE", pick(["g1", "g2", "g3"]), "0", "-1", "WITHSCORES"], () => ["ZCARD", gk()], () => ["TYPE", gk()], () => ["SET", "str", "v"], () => ["ZREM", "g1", who()], () => ["DEL", pick(["g2", "g3"])],
];
const sk = () => pick(["s1", "s1", "s1", "s2", "s3", "str"]);
let clock = 1;
const newer = () => { if (rng() < 0.6) clock += Math.floor(rng() * 3); return pick([`${clock}-*`, `${clock}-*`, `${clock}-*`, String(clock + 1), `${clock}-${int(0, 3)}`]); };
const any = () => pick([`${int(0, clock + 1)}-${int(0, 2)}`, `${int(0, clock + 1)}-0`, int(0, clock + 1)]);
const oddId = () => pick(["0-0", "x-1", "1-", "1-1-1", "", "-", "+", "+5", "007-1", "18446744073709551616", "18446744073709551615-18446744073709551615"]);
const id = () => (rng() < 0.94 ? any() : oddId());
const end = () => pick(["-", "+", "-", "+", any(), any(), `(${any()}`, "(", "(-", id()]);
const fv = () => pick([["f", int(0, 999)], ["f", "v"], ["temp", int(-20, 50), "hum", int(0, 100)], ["temp", "x".repeat(70), "hum", "1"], ["f", int(0, 999)], ["hum", "1", "temp", "2"]]);
const cut = () => pick([["MAXLEN", int(0, 30)], ["MAXLEN", "~", int(0, 30)], ["MAXLEN", "=", int(0, 20)], ["MINID", any()], ["MINID", "~", any()], ["MAXLEN", "~", int(0, 9), "LIMIT", int(0, 12)], ["MAXLEN", "5", "LIMIT", "3"], ["MAXLEN", "-1"], ["MINID", "~", any(), "LIMIT", "7"], ["MAXLEN", "3", "MINID", "4"], ["LIMIT", "3"], ["MAXLEN"], ["BOGUS", "1"]]);
const g = () => pick(["ga", "ga", "gb", "gc"]);
const co = () => pick(["alice", "bob", "carol"]);
const idle = () => pick(["0", "0", "100000", "-5"]);
const streams = [
  ...seq(5, () => () => ["XADD", sk(), newer(), ...fv()]), () => ["XADD", sk(), ...maybe(0.3, "NOMKSTREAM"), ...cut(), newer(), ...fv()], () => ["XADD", sk(), id(), ...fv()], () => ["XADD", sk(), newer(), "odd"], () => ["XADD", "auto", "*", ...fv()], () => ["XADD", "auto", "MAXLEN", "~", "20", "*", ...fv()], () => ["XADD", sk(), newer(), "a", "b", "c"], () => ["XADD", "none", "NOMKSTREAM", "*", "a", "b"],
  () => ["XLEN", sk()], () => ["XRANGE", sk(), "-", "+"], () => ["XRANGE", sk(), end(), end(), ...maybe(0.4, "COUNT", int(-1, 5))], () => ["XREVRANGE", sk(), end(), end(), ...maybe(0.4, "COUNT", int(-1, 5))], () => ["XREVRANGE", sk(), "+", "-", "COUNT", "2"], () => ["XRANGE", sk(), "-", "+", pick(["COUNT", "LIMIT"])], () => ["XRANGE", "auto", "-", "+"],
  () => ["XDEL", sk(), any(), any(), ...maybe(0.1, id())], () => ["XDEL", sk(), any()], () => ["XTRIM", sk(), ...cut()], () => ["XTRIM", sk(), "MAXLEN", int(2, 20)], () => ["XTRIM", "s1", "MINID", any()], () => { const [a, b] = [any(), any()]; return ["XDEL", "s1", a, `${parseInt(a) + 1}-0`, `${parseInt(a) + 1}-1`, b]; },
  () => ["XREAD", ...maybe(0.5, "COUNT", int(-1, 4)), "STREAMS", sk(), pick([id(), "$", "0", "0-0"])], () => ["XREAD", "STREAMS", sk(), sk(), id(), id()], () => ["XREAD", "STREAMS", "s1", "s2", "0"], () => ["XREAD", pick(["NOACK", "FOO", "COUNT"]), "STREAMS", "s1", pick(["0", ">"])], () => ["XREAD", "COUNT", "1", "STREAMS", "s1", ">"],
  () => ["XINFO", "STREAM", sk()], () => ["XINFO", "STREAM", sk()], () => ["XINFO", "STREAM", sk(), "FULL", ...maybe(0.6, "COUNT", int(-1, 4))], () => ["XINFO", "GROUPS", sk()], () => ["XINFO", "CONSUMERS", sk(), g()], () => ["XINFO", pick(["STREAM", "GROUPS", "CONSUMERS", "NOPE"])], () => ["XINFO", "STREAM", "s1", "BAD"], () => ["XINFO", "GROUPS", "s1", "x"],
  () => ["XGROUP", "CREATE", sk(), g(), pick(["$", "0", id()]), ...maybe(0.4, "MKSTREAM"), ...maybe(0.2, "ENTRIESREAD", int(-2, 9))], () => ["XGROUP", "CREATE", pick(["s1", "s2"]), g(), "0"], () => ["XGROUP", "SETID", sk(), g(), pick(["$", "0", id()]), ...maybe(0.3, "ENTRIESREAD", int(-2, 9))], () => (rng() < 0.3 ? ["XGROUP", "DESTROY", sk(), g()] : ["XLEN", "s1"]), () => ["XGROUP", "CREATECONSUMER", sk(), g(), co()], () => (rng() < 0.4 ? ["XGROUP", "DELCONSUMER", sk(), g(), co()] : ["XLEN", "s2"]), () => ["XGROUP", pick(["CREATE", "DESTROY", "WHAT", "SETID"]), "s1", ...maybe(0.5, "ga")],
  ...seq(4, () => () => ["XREADGROUP", "GROUP", g(), co(), ...maybe(0.7, "COUNT", int(0, 5)), ...maybe(0.15, "NOACK"), "STREAMS", sk(), ">"]), () => ["XREADGROUP", "GROUP", g(), co(), ...maybe(0.4, "COUNT", int(0, 3)), "STREAMS", sk(), pick(["0", id(), "$"])], () => ["XREADGROUP", "GROUP", "ga", co(), "STREAMS", "s1", "s2", ">", ">"], () => ["XREADGROUP", "COUNT", "1", "NOACK", "NOACK", "STREAMS", "s1", ">"],
  () => ["XACK", sk(), g(), any(), any(), ...maybe(0.1, id())], () => ["XACK", sk(), g(), any()], () => ["XPENDING", sk(), g()], () => ["XPENDING", sk(), g(), end(), end(), int(-1, 9), ...maybe(0.3, co())], () => ["XPENDING", sk(), g(), "IDLE", idle(), "-", "+", "10", ...maybe(0.3, co())], () => ["XPENDING", "s1", "ga", "-"], () => ["XPENDING", "s1", "ga", "IDLE", "5", "-", "+"],
  () => ["XCLAIM", sk(), g(), co(), idle(), any(), any(), ...maybe(0.3, "IDLE", "200000"), ...maybe(0.2, "RETRYCOUNT", int(0, 5)), ...maybe(0.3, "FORCE"), ...maybe(0.3, "JUSTID"), ...maybe(0.05, "LASTID", any()), ...maybe(0.05, "WHAT")], () => ["XCLAIM", sk(), g(), co(), "x", "1-0"], () => ["XAUTOCLAIM", sk(), g(), co(), idle(), pick(["0", "-", any(), `(${any()}`]), ...maybe(0.6, "COUNT", int(0, 4)), ...maybe(0.3, "JUSTID")],
  // Not below 300: with nodes smaller than one entry, 7.0.15 itself can keep a stale listpack pointer and crash.
  () => ["CONFIG", "SET", "stream-node-max-entries", pick(["3", "5", "10", "100"])], () => ["CONFIG", "SET", "stream-node-max-bytes", pick([int(300, 420), int(300, 420), "4096"])], () => ["TYPE", sk()], () => ["OBJECT", "ENCODING", sk()], () => ["SET", "str", "v"], () => (rng() < 0.15 ? ["DEL", "s1"] : ["XLEN", "s1"]), () => ["XADD", "s1"],
];

// Fixed sequences first: HyperLogLogs that grow from sparse to dense, compared byte for byte.
for (const [k, step] of [["hll", 1], ["hll2", 250], ["hll3", 5000]])
  for (let i = 0; i < 40; i++) {
    await check(["PFADD", k, ...seq(step, (j) => `item:${k}:${i * step + j}`)]);
    await check(["PFCOUNT", k]);
    await check(["GET", k]);
  }
await check(["PFMERGE", "hll", "hll2", "hll3"]);
await check(["PFCOUNT", "hll", "hll2", "hll3"]);
await check(["GET", "hll"]);

const rounds = Number(process.env.ROUNDS ?? 40000);
const groups = { bitmaps, hlls, geos, streams };
for (const [name, cmds] of Object.entries(groups)) {
  await check(["FLUSHALL"]);
  const n = name === "streams" ? rounds : Math.ceil(rounds / 3);
  const before = [checks, bad.length];
  for (let i = 0; i < n; i++) {
    const [a, was] = [pick(cmds)(), bad.length];
    await check(a);
    // One difference would echo through everything that follows, so start clean after it.
    if (bad.length > was || i % 700 === 699) { await check(["FLUSHALL"]); clock = 1; }
  }
  console.log(`${name}: ${checks - before[0]} commands, ${bad.length - before[1]} differences.`);
}
last = [];
sock.destroy();
console.log(`Real server: Redis ${version}. Simulator profile: ${profile}.`);
console.log(`${checks} commands compared, ${bad.length} differences.`);
console.log(Object.entries(per).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", "));
const seen = new Set();
for (const b of bad) {
  const k = b.argv.split(" ").slice(0, 2).join(" ") + b.real.slice(0, 12) + b.sim.slice(0, 12);
  if (seen.has(k) || seen.size >= 25) continue;
  seen.add(k);
  console.log(`\n> ${b.argv}\n  real ${b.real}\n  sim  ${b.sim}`);
}
process.exit(bad.length ? 1 : 0);
