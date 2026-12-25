import { arr, bulk, bulks, err, int, NIL, OK, type Reply } from "./reply";
import { fitsEmbedded, sdsAppend, sdsNew } from "./sizes";
import { fmtDouble, globMatch, I64_MAX, I64_MIN, parseDouble, parseI64 } from "./util";
import { BASELINE, RedisError, type HashVal, type ListVal, type MiniRedis, type SetVal, type ZsetVal } from "./redis";
import { lfuDecayed } from "./evict";
import { subTtls } from "./redis";
import { memberTtlCommands, sweepSources, storeTtls } from "./member-ttl";
import { registerExt } from "./ext";

export type Group = "connection" | "keys" | "string" | "list" | "hash" | "set" | "zset" | "bitmap" | "hyperloglog" | "geo" | "stream" | "transactions" | "server";

export interface CommandSpec {
  name: string;
  /** Positive: exact argument count including the name. Negative: minimum. */
  arity: number;
  group: Group;
  usage: string;
  summary: string;
  complexity: string;
  /** Rejected with OOM when maxmemory can't be honoured (CMD_DENYOOM). */
  denyoom: boolean;
  write: boolean;
  run: (r: MiniRedis, a: string[]) => Reply;
}

// No prototype, so that a word such as "constructor" isn't found by accident.
export const COMMANDS: Record<string, CommandSpec> = Object.create(null);

/** Simulated commands that a 7.0 server doesn't have. The 7.0 profile answers "unknown command", as it does. */
export const NEWER_THAN_70 = new Set<string>();

/** Real commands we recognise by name so the error can be honest about why they fail here. */
export const KNOWN_NOT_SIMULATED = new Set(
  ("acl arcount arget arset auth bgrewriteaof bgsave blmove blmpop blpop brpop bzpopmax bzpopmin client cluster copy debug dump " +
    "eval evalsha evalsha_ro eval_ro fcall fcall_ro function hello hgetdel hgetex hsetex himport hscan hrandfield increx " +
    "lastsave latency lcs lmpop lpos migrate module monitor move msetex psubscribe psync publish pubsub punsubscribe replicaof reset restore role save script shutdown " +
    "slaveof slowlog sort sort_ro spublish sscan ssubscribe subscribe sunsubscribe swapdb sync unsubscribe vadd vsim wait waitaof " +
    "zdiff zdiffstore zinter zinterstore zlexcount zmpop zrandmember zrangebylex zrangestore zremrangebylex zrevrangebylex zscan zunion zunionstore bitconvert bitroarop georadius georadiusbymember georadius_ro georadiusbymember_ro xackdel xcfgset xdelex xidmprecord xnack xsetid pfdebug pfselftest " +
    "ardel ardelrange argetrange argrep arinfo arinsert arlastitems arlen armget armset arnext arop arring arscan arseek asking backup bless blmovem brpoplpush bzmove bzmpop command delex digest failover getex " +
    "hincrbyfloat hmset hotkeys lmovem lolwut msetnx quit readonly readwrite renamenx replconf restore-asking rpoplpush sdiffcard sentinel sflush sintercard substr sunioncard trimslots zintercard zmove zmovemember zrevrangebyscore json.get json.set bf.add bf.exists").split(" "),
);

function def(
  usage: string,
  arity: number,
  group: Group,
  complexity: string,
  summary: string,
  flags: "" | "w" | "wm",
  run: CommandSpec["run"],
): void {
  const name = usage.split(" ")[0].toLowerCase();
  COMMANDS[name] = { name, arity, group, usage, summary, complexity, denyoom: flags === "wm", write: flags !== "", run };
}

const SYNTAX = "ERR syntax error";
const NOT_INT = "ERR value is not an integer or out of range";
const fail = (m: string): never => {
  throw new RedisError(m);
};
const i64 = (s: string, m = NOT_INT): bigint => parseI64(s) ?? fail(m);
const num = (s: string, m = NOT_INT): number => Number(i64(s, m));
const dbl = (s: string, m = "ERR value is not a valid float"): number => parseDouble(s) ?? fail(m);
const up = (s: string) => s.toUpperCase();

/** Turns start/stop with negatives into a clamped [from, to] pair, or null when empty. */
function range(start: number, stop: number, len: number): [number, number] | null {
  if (start < 0) start = Math.max(0, len + start);
  if (stop < 0) stop = len + stop;
  if (start > stop || start >= len || stop < 0) return null;
  return [start, Math.min(stop, len - 1)];
}

/* ------------------------------------------------------------- connection */

def("PING [message]", -1, "connection", "O(1)", "Check that the server answers", "", (_, a) =>
  a.length > 2 ? err("ERR wrong number of arguments for 'ping' command") : a[1] !== undefined ? bulk(a[1]) : { t: "status", v: "PONG" },
);
def("ECHO message", 2, "connection", "O(1)", "Return the message", "", (_, a) => bulk(a[1]));
def("SELECT index", 2, "connection", "O(1)", "Switch logical database (only 0 here)", "", (_, a) => {
  const n = i64(a[1], "ERR value is not an integer or out of range");
  if (n < 0n || n > 15n) return err("ERR DB index is out of range");
  return n === 0n ? OK : err("LAB only database 0 is simulated");
});

/* ------------------------------------------------------------------- keys */

def("DEL key [key ...]", -2, "keys", "O(N) keys; freeing a big value is O(M) in its elements", "Delete keys", "w", (r, a) => {
  const n = a.slice(1).filter((k) => r.remove(k)).length;
  if (n) r.note("Redis deleted the data and freed its memory before it answered. For very big values use UNLINK: it frees the memory in the background.");
  return int(n);
});
def("UNLINK key [key ...]", -2, "keys", "O(1) per key, memory freed later", "Delete keys, freeing memory in the background", "w", (r, a) => {
  const n = a.slice(1).filter((k) => r.remove(k)).length;
  if (n) r.note("The data is gone at once. If a value is big, a helper (a background thread) frees its memory a little later.");
  return int(n);
});
def("EXISTS key [key ...]", -2, "keys", "O(N) keys", "Count how many of the keys exist", "", (r, a) => int(a.slice(1).filter((k) => r.lookup(k)).length));
def("TYPE key", 2, "keys", "O(1)", "Logical type of a key", "", (r, a) => ({ t: "status", v: r.lookup(a[1])?.value.type ?? "none" }));
def("KEYS pattern", 2, "keys", "O(N) over the whole keyspace, blocks the server", "List keys that match a glob", "", (r, a) => {
  r.note(`Redis looked at all keys (${r.db.size}), and other clients would have to wait for that. On a real server use SCAN, which works in small steps.`);
  // keysCommand leaves expired keys out of the reply, but it doesn't delete them.
  return bulks([...r.db.values()].filter((kv) => (kv.expireAt === null || r.now() <= kv.expireAt) && globMatch(a[1], kv.key)).map((kv) => kv.key));
});
def("SCAN cursor [MATCH pattern] [COUNT n] [TYPE type]", -2, "keys", "O(1) per call, O(N) for a full pass", "Iterate over keys in small steps", "", (r, a) => {
  const cur = num(a[1], "ERR invalid cursor");
  let count = 10;
  let match = "*";
  let type: string | null = null;
  for (let i = 2; i < a.length; i += 2) {
    const o = up(a[i]);
    if (a[i + 1] === undefined) return err(SYNTAX);
    if (o === "MATCH") match = a[i + 1];
    else if (o === "COUNT") {
      count = num(a[i + 1]);
      if (count < 1) return err(SYNTAX);
    } else if (o === "TYPE") type = a[i + 1].toLowerCase();
    else return err(SYNTAX);
  }
  const keys = [...r.db.keys()];
  const page = keys.slice(cur, cur + count);
  const next = cur + count >= keys.length ? 0 : cur + count;
  r.note("This lab goes through the keys in the order in which they were added. A real server uses a special order, so that it misses no key when its table of keys grows.");
  const hit = page.filter((k) => {
    const kv = r.lookup(k, "peek");
    return kv && globMatch(match, k) && (!type || kv.value.type === type);
  });
  return arr([bulk(String(next)), bulks(hit)]);
});
def("RANDOMKEY", 1, "keys", "O(1)", "Return a random key", "", (r) => {
  const k = [...r.db.keys()].filter((x) => r.lookup(x, "peek"));
  return k.length ? bulk(k[Math.floor(r.rng() * k.length)]) : NIL;
});
def("RENAME key newkey", 3, "keys", "O(1), plus freeing an overwritten value", "Rename a key", "w", (r, a) => {
  const kv = r.lookup(a[1], "write");
  if (!kv) return err("ERR no such key");
  if (a[1] === a[2]) return OK;
  r.db.delete(a[1]);
  r.db.delete(a[2]);
  const nkv = { ...kv, key: a[2] };
  // The key's length is part of the embedding decision, so a longer name can push the value out.
  if (nkv.value.type === "string" && nkv.value.enc === "embstr" && r.profile !== "7.0" && !fitsEmbedded(a[2].length, nkv.value.s.length))
    nkv.value = { type: "string", enc: "raw", s: nkv.value.s, sds: sdsNew(nkv.value.s.length) };
  r.db.set(a[2], nkv);
  r.dirty++;
  return OK;
});
def("DBSIZE", 1, "keys", "O(1)", "Number of keys, including expired ones not yet deleted", "", (r) => int(r.db.size));
for (const n of ["FLUSHDB", "FLUSHALL"])
  def(`${n} [ASYNC|SYNC]`, -1, "keys", "O(N) keys", "Delete everything", "w", (r) => {
    r.db.clear();
    r.dirty++;
    return OK;
  });
def("TOUCH key [key ...]", -2, "keys", "O(N) keys", "Update last-access time", "", (r, a) => int(a.slice(1).filter((k) => r.lookup(k)).length));

function expireAt(r: MiniRedis, a: string[], unit: number, base: number): Reply {
  const flags = a.slice(3).map(up);
  if (flags.some((f) => !["NX", "XX", "GT", "LT"].includes(f))) return err(`ERR Unsupported option ${a.slice(3).find((f) => !["NX", "XX", "GT", "LT"].includes(up(f)))}`);
  if (flags.includes("NX") && flags.length > 1) return err("ERR NX and XX, GT or LT options at the same time are not compatible");
  if (flags.includes("GT") && flags.includes("LT")) return err("ERR GT and LT options at the same time are not compatible");
  const v = i64(a[2]);
  const when = v * BigInt(unit) + BigInt(base);
  if (when > I64_MAX || v * BigInt(unit) < I64_MIN) return err(`ERR invalid expire time in '${a[0].toLowerCase()}' command`);
  const kv = r.lookup(a[1], "write");
  if (!kv) return int(0);
  const t = Number(when);
  const cur = kv.expireAt;
  if (flags.includes("NX") && cur !== null) return int(0);
  if (flags.includes("XX") && cur === null) return int(0);
  if (flags.includes("GT") && (cur === null || t <= cur)) return int(0);
  if (flags.includes("LT") && cur !== null && t >= cur) return int(0);
  if (t <= r.now()) {
    r.remove(a[1]);
    r.note("The time you gave is already over, so Redis deleted the key at once.");
    return int(1);
  }
  if (cur === null) r.note("Redis stored the moment when this key ends, as 8 extra bytes in front of its data. It also added the key to its table of keys that have an end time.");
  kv.expireAt = t;
  r.changed(a[1]);
  return int(1);
}
def("EXPIRE key seconds [NX|XX|GT|LT]", -3, "keys", "O(1)", "Set a time to live in seconds", "w", (r, a) => expireAt(r, a, 1000, r.now()));
def("PEXPIRE key milliseconds [NX|XX|GT|LT]", -3, "keys", "O(1)", "Set a time to live in milliseconds", "w", (r, a) => expireAt(r, a, 1, r.now()));
def("EXPIREAT key unix-seconds [NX|XX|GT|LT]", -3, "keys", "O(1)", "Expire at a Unix time in seconds", "w", (r, a) => expireAt(r, a, 1000, 0));
def("PEXPIREAT key unix-ms [NX|XX|GT|LT]", -3, "keys", "O(1)", "Expire at a Unix time in milliseconds", "w", (r, a) => expireAt(r, a, 1, 0));
const ttl = (abs: boolean, ms: boolean) => (r: MiniRedis, a: string[]) => {
  const kv = r.lookup(a[1]);
  if (!kv) return int(-2);
  if (kv.expireAt === null) return int(-1);
  const v = Math.max(0, abs ? kv.expireAt : kv.expireAt - r.now());
  return int(ms ? v : abs ? Math.floor((v + 500) / 1000) : Math.floor((v + 500) / 1000));
};
def("TTL key", 2, "keys", "O(1)", "Seconds left: -1 means no expiry, -2 means no key", "", ttl(false, false));
def("PTTL key", 2, "keys", "O(1)", "Milliseconds left", "", ttl(false, true));
def("EXPIRETIME key", 2, "keys", "O(1)", "Expiry as a Unix time in seconds", "", ttl(true, false));
def("PEXPIRETIME key", 2, "keys", "O(1)", "Expiry as a Unix time in milliseconds", "", ttl(true, true));
def("PERSIST key", 2, "keys", "O(1)", "Remove the expiry", "w", (r, a) => {
  const kv = r.lookup(a[1], "write");
  if (!kv || kv.expireAt === null) return int(0);
  kv.expireAt = null;
  r.changed(a[1]);
  return int(1);
});
def("OBJECT ENCODING|IDLETIME|FREQ|REFCOUNT key", -2, "keys", "O(1)", "Inspect how a value is stored", "", (r, a) => {
  const sub = up(a[1]);
  if (!["ENCODING", "IDLETIME", "FREQ", "REFCOUNT"].includes(sub)) return err(`ERR unknown subcommand '${a[1]}'. Try OBJECT HELP.`);
  if (a.length !== 3) return err(`ERR wrong number of arguments for 'object|${a[1].toLowerCase()}' command`);
  const kv = r.db.get(a[2]);
  if (!kv || (kv.expireAt !== null && kv.expireAt < r.now())) return NIL;
  if (sub === "ENCODING") return bulk(kv.value.enc);
  if (sub === "REFCOUNT") return int(r.profile === "7.0" && kv.value.enc === "int" && Number(kv.value.s) >= 0 && Number(kv.value.s) < 10000 ? 2147483647 : 1);
  if (sub === "IDLETIME") {
    if (r.policy.endsWith("lfu"))
      return err("ERR An LFU maxmemory policy is selected, idle time not tracked. Please note that when switching between policies at runtime LRU and LFU data will take some time to adjust.");
    return int(Math.floor((r.now() - kv.lru) / 1000));
  }
  if (!r.policy.endsWith("lfu"))
    return err("ERR An LFU maxmemory policy is not selected, access frequency not tracked. Please note that when switching between policies at runtime LRU and LFU data will take some time to adjust.");
  return int(lfuDecayed(kv.freq, kv.ldt, r.now(), r.cfg("lfu-decay-time")));
});

/* ---------------------------------------------------------------- strings */

const str = (r: MiniRedis, k: string, mode: "read" | "write" = "read") => r.typed(k, "string", mode);

/** The size that the notes before it name is without this. */
const ENDS = "The moment when this key ends takes 8 more bytes, in front of the data.";
def("SET key value [NX|XX] [GET] [EX s|PX ms|EXAT t|PXAT t|KEEPTTL]", -3, "string", "O(1)", "Store a string, replacing whatever was there", "wm", (r, a) => {
  let nx = false;
  let xx = false;
  let get = false;
  let keep = false;
  let when: number | null = null;
  for (let i = 3; i < a.length; i++) {
    const o = up(a[i]);
    if (o === "NX" && !xx) nx = true;
    else if (o === "XX" && !nx) xx = true;
    else if (o === "GET") get = true;
    else if (o === "KEEPTTL" && when === null) keep = true;
    else if (["EX", "PX", "EXAT", "PXAT"].includes(o) && a[i + 1] !== undefined && when === null && !keep) {
      const v = i64(a[++i]);
      if (v <= 0n) return err("ERR invalid expire time in 'set' command");
      const ms = o === "EX" || o === "EXAT" ? v * 1000n : v;
      if (ms > I64_MAX) return err("ERR invalid expire time in 'set' command");
      when = Number(ms) + (o.endsWith("AT") ? 0 : r.now());
    } else return err(SYNTAX);
  }
  const old = r.lookup(a[1], get ? "read" : "write");
  if (get && old && old.value.type !== "string") return fail("WRONGTYPE Operation against a key holding the wrong kind of value");
  const prev: Reply = old && old.value.type === "string" ? bulk(old.value.s) : NIL;
  if ((nx && old) || (xx && !old)) return get ? prev : NIL;
  if (old && old.value.type !== "string") r.note(`SET replaced the ${old.value.type} that was stored under this name. A plain SET can replace a value of any type.`);
  if (old && old.expireAt !== null && !keep && when === null) r.note("This key had an end time (a TTL), and SET removed it. Add KEEPTTL to the command if you want to keep the time.");
  const kv = r.put(a[1], r.makeString(a[1], a[2]), keep);
  if (when !== null) {
    kv.expireAt = when;
    r.note(ENDS);
  }
  return get ? prev : OK;
});
def("GET key", 2, "string", "O(1)", "Read a string", "", (r, a) => {
  const v = str(r, a[1]);
  return v ? bulk(v.s) : NIL;
});
def("GETDEL key", 2, "string", "O(1)", "Read a string and delete it", "w", (r, a) => {
  const v = str(r, a[1], "write");
  if (!v) return NIL;
  r.remove(a[1]);
  return bulk(v.s);
});
def("GETSET key value", 3, "string", "O(1)", "Replace a string and return the old one (SET ... GET is preferred)", "wm", (r, a) => {
  const v = str(r, a[1]);
  r.put(a[1], r.makeString(a[1], a[2]));
  return v ? bulk(v.s) : NIL;
});
def("SETNX key value", 3, "string", "O(1)", "Store only if the key is missing", "wm", (r, a) => {
  if (r.lookup(a[1], "write")) return int(0);
  r.put(a[1], r.makeString(a[1], a[2]));
  return int(1);
});
for (const [n, u] of [["SETEX", 1000], ["PSETEX", 1]] as const)
  def(`${n} key ${u === 1 ? "milliseconds" : "seconds"} value`, 4, "string", "O(1)", "Store with an expiry", "wm", (r, a) => {
    const t = num(a[2]);
    if (t <= 0) return err(`ERR invalid expire time in '${n.toLowerCase()}' command`);
    r.put(a[1], r.makeString(a[1], a[3])).expireAt = r.now() + t * u;
    r.note(ENDS);
    return OK;
  });
def("MSET key value [key value ...]", -3, "string", "O(N) keys", "Store several strings atomically", "wm", (r, a) => {
  if (a.length % 2 === 0) return err("ERR wrong number of arguments for 'mset' command");
  for (let i = 1; i < a.length; i += 2) r.put(a[i], r.makeString(a[i], a[i + 1]));
  return OK;
});
def("MGET key [key ...]", -2, "string", "O(N) keys", "Read several strings", "", (r, a) =>
  arr(
    a.slice(1).map((k) => {
      const kv = r.lookup(k);
      return kv && kv.value.type === "string" ? bulk(kv.value.s) : NIL;
    }),
  ),
);
def("STRLEN key", 2, "string", "O(1)", "Length in bytes, read from the header", "", (r, a) => int(str(r, a[1])?.s.length ?? 0));
def("APPEND key value", 3, "string", "O(1) amortised", "Append to a string", "wm", (r, a) => {
  const v = str(r, a[1], "write");
  if (!v) {
    r.put(a[1], r.makeString(a[1], a[2]));
    return int(a[2].length);
  }
  const res = sdsAppend(r.makeRaw(v), a[2].length);
  if (res.reallocated)
    r.note(`There was not enough free room for the new text, so Redis asked for a bigger block of memory: ${res.requested} bytes (${res.requested === 2 * (v.s.length + a[2].length) ? "twice the new length" : "the new length plus 1 MB"}). It got room for ${res.sds.alloc} bytes of text.`);
  else r.note(`The new text fitted into the free room behind the old one, so Redis needed no new memory. ${res.sds.alloc - res.sds.len} bytes are still free.`);
  v.sds = res.sds;
  v.s += a[2];
  r.changed(a[1]);
  return int(v.s.length);
});
def("GETRANGE key start end", 4, "string", "O(N) in the bytes returned", "Read part of a string", "", (r, a) => {
  const s = num(a[2]);
  const e = num(a[3]);
  const v = str(r, a[1]);
  if (!v || v.s.length === 0 || (s < 0 && e < 0 && s > e)) return bulk("");
  const len = v.s.length;
  const from = Math.max(0, s < 0 ? len + s : s);
  const to = Math.min(len - 1, Math.max(0, e < 0 ? len + e : e));
  return bulk(from > to ? "" : v.s.slice(from, to + 1));
});
def("SETRANGE key offset value", 4, "string", "O(M) in the value", "Overwrite part of a string, padding with zero bytes", "wm", (r, a) => {
  const off = num(a[2]);
  if (off < 0) return err("ERR offset is out of range");
  let v = str(r, a[1], "write");
  if (a[3].length === 0) return int(v?.s.length ?? 0);
  if (off + a[3].length > 512 * 1024 * 1024) return err("ERR string exceeds maximum allowed size (proto-max-bulk-len)");
  if (off > 1e6) return err("LAB offsets above 1,000,000 are blocked so the page stays responsive");
  if (!v) {
    r.put(a[1], { type: "string", enc: "raw", s: "", sds: null });
    v = str(r, a[1], "write");
  }
  if (!v) return int(0);
  const sds = r.makeRaw(v);
  const need = Math.max(v.s.length, off + a[3].length);
  v.sds = sdsAppend(sds, need - v.s.length).sds;
  const pad = v.s.padEnd(need, "\0");
  v.s = pad.slice(0, off) + a[3] + pad.slice(off + a[3].length);
  r.changed(a[1]);
  return int(v.s.length);
});
function incr(r: MiniRedis, key: string, by: bigint): Reply {
  const v = str(r, key, "write");
  const cur = v ? i64(v.s) : 0n;
  const next = cur + by;
  if (next > I64_MAX || next < I64_MIN) return err("ERR increment or decrement would overflow");
  if (v) {
    r.note(v.enc === "int" ? "Redis changed the number in place, without new memory. It keeps a whole number in the 8 bytes that otherwise hold a memory address (a pointer)." : "The value was stored as text. Redis read the text as a number, and stored the result as a number (the form called int).");
    v.enc = "int";
    v.sds = null;
    v.s = next.toString();
    r.changed(key);
  } else r.put(key, r.makeString(key, next.toString()));
  return int(next);
}
def("INCR key", 2, "string", "O(1)", "Add 1", "wm", (r, a) => incr(r, a[1], 1n));
def("DECR key", 2, "string", "O(1)", "Subtract 1", "wm", (r, a) => incr(r, a[1], -1n));
def("INCRBY key increment", 3, "string", "O(1)", "Add an integer", "wm", (r, a) => incr(r, a[1], i64(a[2])));
def("DECRBY key decrement", 3, "string", "O(1)", "Subtract an integer", "wm", (r, a) => {
  const v = i64(a[2]);
  return v === I64_MIN ? err("ERR decrement would overflow") : incr(r, a[1], -v);
});
def("INCRBYFLOAT key increment", 3, "string", "O(1)", "Add a floating point number", "wm", (r, a) => {
  const v = str(r, a[1], "write");
  const cur = v ? dbl(v.s) : 0;
  const next = cur + dbl(a[2]);
  if (!Number.isFinite(next)) return err("ERR increment would produce NaN or Infinity");
  // Redis uses long double and prints 17 significant digits; 15 hides the JS double noise.
  const [ia, ib] = [v ? parseI64(v.s) : 0n, parseI64(a[2])];
  if ((ia === null || ib === null) && Math.abs(next) > Number.MAX_SAFE_INTEGER)
    return err("LAB fractions on numbers above 2^53 need long double, which the browser doesn't have");
  const s = ia !== null && ib !== null ? (ia + ib).toString() : fmtDouble(Number(next.toPrecision(15)));
  r.put(a[1], { type: "string", enc: r.profile === "7.0" || fitsEmbedded(a[1].length, s.length) ? "embstr" : "raw", s, sds: null }, true);
  return bulk(s);
});

/* ------------------------------------------------------------------ lists */

const list = (r: MiniRedis, k: string, mode: "read" | "write" = "read") => r.typed(k, "list", mode);

function push(r: MiniRedis, key: string, vals: string[], where: "head" | "tail", mustExist: boolean): Reply {
  if (!list(r, key, "write")) {
    if (mustExist) return int(0);
    r.put(key, { type: "list", enc: "listpack", items: [] });
  }
  const kv = r.db.get(key);
  if (!kv) return int(0);
  r.listGrow(kv, vals);
  for (const v of vals) r.listPush(kv.value as ListVal, v, where);
  r.changed(key);
  return int(r.listItems(kv.value as ListVal).length);
}
def("LPUSH key element [element ...]", -3, "list", "O(1) per element", "Add to the head", "wm", (r, a) => push(r, a[1], a.slice(2), "head", false));
def("RPUSH key element [element ...]", -3, "list", "O(1) per element", "Add to the tail", "wm", (r, a) => push(r, a[1], a.slice(2), "tail", false));
def("LPUSHX key element [element ...]", -3, "list", "O(1) per element", "Add to the head only if the list exists", "wm", (r, a) => push(r, a[1], a.slice(2), "head", true));
def("RPUSHX key element [element ...]", -3, "list", "O(1) per element", "Add to the tail only if the list exists", "wm", (r, a) => push(r, a[1], a.slice(2), "tail", true));

function popOne(l: ListVal, where: "head" | "tail"): string | undefined {
  if (l.enc === "listpack") return where === "head" ? l.items.shift() : l.items.pop();
  const node = where === "head" ? l.nodes[0] : l.nodes[l.nodes.length - 1];
  if (!node) return undefined;
  const v = where === "head" ? node.shift() : node.pop();
  if (node.length === 0) {
    if (where === "head") l.nodes.shift();
    else l.nodes.pop();
  }
  return v;
}
function afterListRemoval(r: MiniRedis, key: string): void {
  const kv = r.db.get(key);
  if (!kv || kv.value.type !== "list") return;
  if (r.listItems(kv.value).length === 0) {
    r.remove(key);
    r.note("That was the last value in the list, so Redis deleted the key too. It never keeps an empty list.");
  } else r.listShrink(kv);
  r.changed(key);
}
function pop(r: MiniRedis, a: string[], where: "head" | "tail"): Reply {
  if (a.length > 3) return err(`ERR wrong number of arguments for '${a[0].toLowerCase()}' command`);
  const count = a[2] === undefined ? null : num(a[2], "ERR value is out of range, must be positive");
  if (count !== null && count < 0) return err("ERR value is out of range, must be positive");
  const l = list(r, a[1], "write");
  if (!l) return count === null ? NIL : { t: "nilarray" };
  if (count === 0) return arr([]);
  const out: string[] = [];
  for (let i = 0; i < (count ?? 1); i++) {
    const v = popOne(l, where);
    if (v === undefined) break;
    out.push(v);
  }
  afterListRemoval(r, a[1]);
  return count === null ? bulk(out[0]) : bulks(out);
}
def("LPOP key [count]", -2, "list", "O(1) per element", "Remove from the head", "w", (r, a) => pop(r, a, "head"));
def("RPOP key [count]", -2, "list", "O(1) per element", "Remove from the tail", "w", (r, a) => pop(r, a, "tail"));
def("LLEN key", 2, "list", "O(1)", "Number of elements", "", (r, a) => {
  const l = list(r, a[1]);
  return int(l ? r.listItems(l).length : 0);
});
def("LRANGE key start stop", 4, "list", "O(S+N): S to reach start, N returned", "Read a range of elements", "", (r, a) => {
  const s = num(a[2]);
  const e = num(a[3]);
  const l = list(r, a[1]);
  if (!l) return arr([]);
  const items = r.listItems(l);
  const g = range(s, e, items.length);
  return bulks(g ? items.slice(g[0], g[1] + 1) : []);
});
def("LINDEX key index", 3, "list", "O(N) in the nodes crossed", "Read one element by position", "", (r, a) => {
  const l = list(r, a[1]);
  const i = num(a[2]);
  if (!l) return NIL;
  const items = r.listItems(l);
  if (l.enc === "quicklist") r.note("This list is stored in blocks (nodes), and Redis knows how many values each block holds. So it skipped whole blocks and searched only inside one.");
  const v = items[i < 0 ? items.length + i : i];
  return v === undefined ? NIL : bulk(v);
});
def("LSET key index element", 4, "list", "O(N) in the nodes crossed", "Replace one element", "wm", (r, a) => {
  const l = list(r, a[1], "write");
  if (!l) return err("ERR no such key");
  const i = num(a[2]);
  const items = r.listItems(l).slice();
  const at = i < 0 ? items.length + i : i;
  if (at < 0 || at >= items.length) return err("ERR index out of range");
  items[at] = a[3];
  r.listReplace(r.db.get(a[1]) as never, items);
  r.changed(a[1]);
  return OK;
});
def("LINSERT key BEFORE|AFTER pivot element", 5, "list", "O(N) to find the pivot", "Insert next to an element", "wm", (r, a) => {
  const w = up(a[2]);
  if (w !== "BEFORE" && w !== "AFTER") return err(SYNTAX);
  const l = list(r, a[1], "write");
  if (!l) return int(0);
  const items = r.listItems(l).slice();
  const i = items.indexOf(a[3]);
  if (i === -1) return int(-1);
  const kv = r.db.get(a[1]) as never;
  r.listGrow(kv, [a[4]]);
  items.splice(w === "BEFORE" ? i : i + 1, 0, a[4]);
  r.listReplace(kv, items);
  r.changed(a[1]);
  return int(items.length);
});
def("LREM key count element", 4, "list", "O(N)", "Remove matching elements", "w", (r, a) => {
  const c = num(a[2]);
  const l = list(r, a[1], "write");
  if (!l) return int(0);
  let items = r.listItems(l).slice();
  const before = items.length;
  let left = c === 0 ? Infinity : Math.abs(c);
  if (c < 0) items.reverse();
  items = items.filter((x) => !(x === a[3] && left-- > 0));
  if (c < 0) items.reverse();
  if (items.length !== before) {
    r.listReplace(r.db.get(a[1]) as never, items);
    afterListRemoval(r, a[1]);
  }
  return int(before - items.length);
});
def("LTRIM key start stop", 4, "list", "O(N) in the elements removed", "Keep only a range", "w", (r, a) => {
  const s = num(a[2]);
  const e = num(a[3]);
  const l = list(r, a[1], "write");
  if (!l) return OK;
  const items = r.listItems(l);
  const g = range(s, e, items.length);
  r.listReplace(r.db.get(a[1]) as never, g ? items.slice(g[0], g[1] + 1) : []);
  afterListRemoval(r, a[1]);
  return OK;
});
def("LMOVE source destination LEFT|RIGHT LEFT|RIGHT", 5, "list", "O(1)", "Move one element between lists atomically", "wm", (r, a) => {
  const from = up(a[3]);
  const to = up(a[4]);
  if (![from, to].every((x) => x === "LEFT" || x === "RIGHT")) return err(SYNTAX);
  const l = list(r, a[1], "write");
  if (!l) return NIL;
  list(r, a[2], "write");
  const v = popOne(l, from === "LEFT" ? "head" : "tail") as string;
  if (a[1] !== a[2]) afterListRemoval(r, a[1]);
  push(r, a[2], [v], to === "LEFT" ? "head" : "tail", false);
  return bulk(v);
});

/* ----------------------------------------------------------------- hashes */

const hash = (r: MiniRedis, k: string, mode: "read" | "write" = "read") => r.typed(k, "hash", mode);
/** A command that looks at a field deletes it first if its own expiry has passed. */
function liveHash(r: MiniRedis, k: string, fields: string[], mode: "read" | "write" = "read") {
  const h = hash(r, k, mode);
  return h && r.dropExpired(k, fields) ? hash(r, k, mode) : h;
}
function hashForWrite(r: MiniRedis, k: string) {
  if (!hash(r, k, "write")) r.put(k, { type: "hash", enc: "listpack", pairs: [] });
  const kv = r.db.get(k);
  if (!kv) throw new RedisError("ERR internal");
  return kv;
}
def("HSET key field value [field value ...]", -4, "hash", "O(1) per field", "Set fields. Replies with the number of new fields", "wm", (r, a) => {
  if (a.length % 2 === 1) return err("ERR wrong number of arguments for 'hset' command");
  const kv = hashForWrite(r, a[1]);
  const args = a.slice(2);
  const max = r.cfg("hash-max-listpack-entries");
  const maxV = r.cfg("hash-max-listpack-value");
  const compact = kv.value.enc.startsWith("template");
  if (args.length / 2 > max && !compact) r.hashConvert(kv, `This one command brings more than ${max} fields (the limit is hash-max-listpack-entries)`, args.length / 2);
  else if (!compact && args.some((x) => x.length > maxV)) r.hashConvert(kv, `A field or a value is longer than ${maxV} bytes (the limit is hash-max-listpack-value)`);
  const pairs: [string, string][] = [];
  for (let i = 0; i < args.length; i += 2) pairs.push([args[i], args[i + 1]]);
  const n = r.hashSetAll(kv, pairs);
  r.hashCompact(kv);
  r.changed(a[1]);
  return int(n);
});
def("HSETNX key field value", 4, "hash", "O(1)", "Set a field only if it is missing", "wm", (r, a) => {
  const h = liveHash(r, a[1], [a[2]], "write");
  if (h && r.hashGet(h, a[2]) !== undefined) return int(0);
  const kv = hashForWrite(r, a[1]);
  r.hashSet(kv, a[2], a[3]);
  r.hashCompact(kv);
  r.changed(a[1]);
  return int(1);
});
def("HGET key field", 3, "hash", "O(1) in a hash table, O(N) scan in a listpack", "Read one field", "", (r, a) => {
  const h = liveHash(r, a[1], [a[2]]);
  if (h?.enc === "listpack") r.note(`This hash is small, so it is stored in one block (a listpack). Redis looked through its fields one after another (${h.pairs.length} in total).`);
  const v = h && r.hashGet(h, a[2]);
  return v === undefined || v === null ? NIL : bulk(v);
});
def("HMGET key field [field ...]", -3, "hash", "O(N) fields asked for", "Read several fields", "", (r, a) => {
  const h = liveHash(r, a[1], a.slice(2));
  return arr(
    a.slice(2).map((f) => {
      const v = h ? r.hashGet(h, f) : undefined;
      return v === undefined ? NIL : bulk(v);
    }),
  );
});
def("HGETALL key", 2, "hash", "O(N) in the size of the hash", "Read every field and value", "", (r, a) => {
  const h = hash(r, a[1]);
  return { t: "map", v: h ? r.hashPairs(h).map(([f, v]) => [bulk(f), bulk(v)]) : [] };
});
def("HKEYS key", 2, "hash", "O(N)", "Every field name", "", (r, a) => {
  const h = hash(r, a[1]);
  return bulks(h ? r.hashPairs(h).map((p) => p[0]) : []);
});
def("HVALS key", 2, "hash", "O(N)", "Every value", "", (r, a) => {
  const h = hash(r, a[1]);
  return bulks(h ? r.hashPairs(h).map((p) => p[1]) : []);
});
def("HLEN key", 2, "hash", "O(1)", "Number of fields", "", (r, a) => {
  const h = hash(r, a[1]);
  if (h && r.hashPairs(h).length < r.hashSize(h)) r.note("HLEN also counts fields whose time is over but which Redis hasn't deleted yet.");
  return int(h ? r.hashSize(h) : 0);
});
def("HEXISTS key field", 3, "hash", "O(1) in a hash table", "Does the field exist?", "", (r, a) => {
  const h = liveHash(r, a[1], [a[2]]);
  return int(h ? r.hashGet(h, a[2]) !== undefined : false);
});
def("HSTRLEN key field", 3, "hash", "O(1)", "Length of a value in bytes", "", (r, a) => {
  const h = liveHash(r, a[1], [a[2]]);
  return int((h && r.hashGet(h, a[2])?.length) ?? 0);
});
def("HDEL key field [field ...]", -3, "hash", "O(1) per field", "Delete fields", "w", (r, a) => {
  const h = hash(r, a[1], "write");
  if (!h) return int(0);
  const n = r.hashRemove(h, ...a.slice(2));
  if (r.hashSize(h) === 0) {
    r.remove(a[1]);
    r.note("That was the last field, so Redis deleted the key too.");
  } else if (h.enc === "hashtable") r.note("This hash is stored as a hash table. It never changes back to the small form (a listpack), even when only a few fields are left.");
  r.changed(a[1]);
  return int(n);
});
def("HINCRBY key field increment", 4, "hash", "O(1)", "Add an integer to a field", "wm", (r, a) => {
  const by = i64(a[3]);
  const h = liveHash(r, a[1], [a[2]], "write");
  const cur = h ? r.hashGet(h, a[2]) : undefined;
  const v = cur === undefined ? 0n : i64(cur, "ERR hash value is not an integer");
  if (v + by > I64_MAX || v + by < I64_MIN) return err("ERR increment or decrement would overflow");
  const kv = hashForWrite(r, a[1]);
  r.hashSet(kv, a[2], (v + by).toString(), true);
  r.hashCompact(kv);
  r.changed(a[1]);
  return int(v + by);
});

/* ------------------------------------------------------------------- sets */

const set = (r: MiniRedis, k: string, mode: "read" | "write" = "read") => r.typed(k, "set", mode);
/** SADD, SPOP, SRANDMEMBER and the STORE commands delete every expired member first. */
function sweptSet(r: MiniRedis, k: string, mode: "read" | "write" = "read") {
  const s = set(r, k, mode);
  return s && r.dropExpired(k) ? set(r, k, mode) : s;
}
function liveSet(r: MiniRedis, k: string, members: string[]) {
  const s = set(r, k);
  return s && r.dropExpired(k, members) ? set(r, k) : s;
}
def("SADD key member [member ...]", -3, "set", "O(1) per member", "Add members", "wm", (r, a) => {
  if (!sweptSet(r, a[1], "write")) r.put(a[1], r.setCreate(a[2], a.length - 2));
  const kv = r.db.get(a[1]);
  if (!kv) return int(0);
  let n = 0;
  for (const m of a.slice(2)) {
    const res = r.setAdd(kv.value as SetVal, m);
    kv.value = res.set;
    if (res.added) n++;
  }
  r.changed(a[1]);
  return int(n);
});
def("SREM key member [member ...]", -3, "set", "O(1) per member", "Remove members", "w", (r, a) => {
  const s = set(r, a[1], "write");
  if (!s) return int(0);
  const n = a.slice(2).filter((m) => r.setRemove(s, m)).length;
  if (r.setSize(s) === 0) r.remove(a[1]);
  r.changed(a[1]);
  return int(n);
});
def("SISMEMBER key member", 3, "set", "O(1) hash table, O(log N) intset, O(N) listpack", "Is it a member?", "", (r, a) => {
  const s = liveSet(r, a[1], [a[2]]);
  return int(s ? r.setHas(s, a[2]) : false);
});
def("SMISMEMBER key member [member ...]", -3, "set", "O(N) members asked for", "Check several members", "", (r, a) => {
  const s = liveSet(r, a[1], a.slice(2));
  return arr(a.slice(2).map((m) => int(s ? r.setHas(s, m) : false)));
});
def("SMEMBERS key", 2, "set", "O(N)", "Every member", "", (r, a) => {
  const s = set(r, a[1]);
  return { t: "set", v: s ? r.setMembers(s).map(bulk) : [] };
});
def("SCARD key", 2, "set", "O(1)", "Number of members", "", (r, a) => {
  const s = set(r, a[1]);
  if (s && r.setMembers(s).length < r.setSize(s)) r.note("SCARD also counts members whose time is over but which Redis hasn't deleted yet.");
  return int(s ? r.setSize(s) : 0);
});
def("SPOP key [count]", -2, "set", "O(1) per member", "Remove random members", "w", (r, a) => {
  const count = a[2] === undefined ? null : num(a[2], "ERR value is out of range, must be positive");
  if (count !== null && count < 0) return err("ERR value is out of range, must be positive");
  const s = sweptSet(r, a[1], "write");
  if (!s) return count === null ? NIL : { t: "set", v: [] };
  const out: string[] = [];
  for (let i = 0; i < (count ?? 1); i++) {
    const m = r.setMembers(s);
    if (!m.length) break;
    const v = m[Math.floor(r.rng() * m.length)];
    r.setRemove(s, v);
    out.push(v);
  }
  if (r.setSize(s) === 0) r.remove(a[1]);
  r.changed(a[1]);
  return count === null ? bulk(out[0]) : { t: "set", v: out.map(bulk) };
});
def("SRANDMEMBER key [count]", -2, "set", "O(N) in count", "Read random members", "", (r, a) => {
  const s = sweptSet(r, a[1]);
  const count = a[2] === undefined ? null : num(a[2]);
  if (!s) return count === null ? NIL : arr([]);
  const m = r.setMembers(s).slice();
  const pick = () => m[Math.floor(r.rng() * m.length)];
  if (count === null) return bulk(pick());
  if (count < 0) return bulks(Array.from({ length: Math.min(-count, 1000) }, pick));
  const out: string[] = [];
  while (out.length < count && m.length) out.push(m.splice(Math.floor(r.rng() * m.length), 1)[0]);
  return bulks(out);
});
def("SMOVE source destination member", 4, "set", "O(1)", "Move a member between sets", "w", (r, a) => {
  const src = r.lookup(a[1], "write");
  if (!src) return int(0); // A missing source answers before the destination's type is checked.
  const s = set(r, a[1], "write");
  const d = set(r, a[2], "write");
  if (!s || !r.setHas(s, a[3])) return int(0);
  if (a[1] === a[2]) return int(1);
  const when = subTtls(s)?.get(a[3]) ?? null;
  r.setRemove(s, a[3]);
  if (r.setSize(s) === 0) r.remove(a[1]);
  if (!d) r.put(a[2], r.setCreate(a[3], 1));
  const kv = r.db.get(a[2]);
  if (kv) {
    kv.value = r.setAdd(kv.value as SetVal, a[3]).set;
    // The member's own expiry travels with it, and replaces the one it had in the destination.
    if (when !== null || subTtls(kv.value)) r.setMemberExpiry(kv, a[3], when);
  }
  return int(1);
});

export type SetOp = "inter" | "union" | "diff";
export interface SetOpTrace {
  /** Membership tests or insertions performed. */
  probes: number;
  order: string[];
  algorithm?: 1 | 2;
}
/** Set algebra with the same evaluation order as t_set.c, so the work can be counted. */
export function setOp(r: MiniRedis, op: SetOp, keys: string[]): { members: string[]; trace: SetOpTrace } {
  const sets = keys.map((k) => ({ k, s: set(r, k) }));
  const size = (x: (typeof sets)[number]) => (x.s ? r.setSize(x.s) : 0);
  const mem = (x: (typeof sets)[number]) => (x.s ? r.setMembers(x.s) : []);
  if (op === "inter") {
    if (sets.some((x) => !x.s)) return { members: [], trace: { probes: 0, order: keys } };
    const sorted = sets.slice().sort((x, y) => size(x) - size(y));
    let probes = 0;
    const members = mem(sorted[0]).filter((m) =>
      sorted.slice(1).every((x) => {
        probes++;
        return x.s && r.setHas(x.s, m);
      }),
    );
    return { members, trace: { probes, order: sorted.map((x) => x.k) } };
  }
  if (op === "union") {
    const out = new Set<string>();
    let probes = 0;
    for (const x of sets) for (const m of mem(x)) {
      probes++;
      out.add(m);
    }
    return { members: [...out], trace: { probes, order: keys } };
  }
  if (!sets[0].s) return { members: [], trace: { probes: 0, order: keys } };
  // Algorithm 1 is O(N*M) with a head start of half its cost; algorithm 2 is O(total elements).
  let one = 0;
  let two = 0;
  for (const x of sets) {
    if (!x.s) continue;
    one += size(sets[0]);
    two += size(x);
  }
  const algorithm = Math.floor(one / 2) <= two ? 1 : 2;
  let probes = 0;
  if (algorithm === 1) {
    const rest = sets.slice(1).sort((x, y) => size(y) - size(x));
    const members = mem(sets[0]).filter((m) =>
      rest.every((x) => {
        if (!x.s) return true;
        probes++;
        return !r.setHas(x.s, m);
      }),
    );
    return { members, trace: { probes, order: [keys[0], ...rest.map((x) => x.k)], algorithm } };
  }
  const out = new Set(mem(sets[0]));
  probes += out.size;
  for (const x of sets.slice(1)) {
    for (const m of mem(x)) {
      probes++;
      out.delete(m);
    }
    if (out.size === 0) break;
  }
  return { members: [...out], trace: { probes, order: keys, algorithm } };
}
function storeSet(r: MiniRedis, dst: string, members: string[]): Reply {
  if (members.length === 0) {
    r.remove(dst);
    return int(0);
  }
  const ints = members.every((m) => parseI64(m) !== null);
  let s: SetVal = ints ? { type: "set", enc: "intset", ints: [] } : r.setCreate("x", 1);
  for (const m of members) s = r.setAdd(s, m).set;
  r.put(dst, s);
  return int(members.length);
}
for (const [n, op, cx] of [
  ["SINTER", "inter", "O(N*M): N in the smallest set, M sets"],
  ["SUNION", "union", "O(N) over all members"],
  ["SDIFF", "diff", "O(N) over all members, or O(N*M)"],
] as const) {
  def(`${n} key [key ...]`, -2, "set", cx, `Compute the ${op === "inter" ? "intersection" : op === "diff" ? "difference (first minus the rest)" : "union"}`, "", (r, a) => {
    const { members, trace } = setOp(r, op, a.slice(1));
    r.note(
      op === "inter"
        ? `Redis started with the smallest set ("${trace.order[0]}") and looked for its members in the other sets. That took ${trace.probes} ${trace.probes === 1 ? "check" : "checks"}.`
        : op === "union"
          ? `Redis put all members (${trace.probes}) into a new temporary set, which keeps each of them only once.`
          : `Redis knows two ways to do this. It took way ${trace.algorithm ?? 1}, which it expects to need less work here: ${trace.probes} ${trace.probes === 1 ? "step" : "steps"}.`,
    );
    return { t: "set", v: members.map(bulk) };
  });
  def(`${n}STORE destination key [key ...]`, -3, "set", cx, `${n} and store the result`, "wm", (r, a) => {
    const from = a.slice(2);
    sweepSources(r, from);
    const { members } = setOp(r, op, from);
    const ttls = storeTtls(r, op, from, members);
    const reply = storeSet(r, a[1], members);
    const kv = r.db.get(a[1]);
    if (kv) for (const [m, when] of ttls) r.setMemberExpiry(kv, m, when);
    return reply;
  });
}

memberTtlCommands(def, NEWER_THAN_70);

/* ------------------------------------------------------------ sorted sets */

const zset = (r: MiniRedis, k: string, mode: "read" | "write" = "read") => r.typed(k, "zset", mode);
const score = (v: number): Reply => ({ t: "double", v: fmtDouble(v) });

def("ZADD key [NX|XX] [GT|LT] [CH] [INCR] score member [score member ...]", -4, "zset", "O(log N) per member", "Add members or change scores", "wm", (r, a) => {
  let i = 2;
  const f = new Set<string>();
  while (i < a.length && ["NX", "XX", "GT", "LT", "CH", "INCR"].includes(up(a[i]))) f.add(up(a[i++]));
  const rest = a.slice(i);
  if (rest.length === 0 || rest.length % 2) return err(SYNTAX);
  if (f.has("NX") && f.has("XX")) return err("ERR XX and NX options at the same time are not compatible");
  if ((f.has("GT") && f.has("LT")) || (f.has("NX") && (f.has("GT") || f.has("LT"))))
    return err("ERR GT, LT, and/or NX options at the same time are not compatible");
  if (f.has("INCR") && rest.length > 2) return err("ERR INCR option supports a single increment-element pair");
  const scores = rest.filter((_, k) => k % 2 === 0).map((s) => dbl(s));
  const members = rest.filter((_, k) => k % 2 === 1);
  if (!zset(r, a[1], "write")) {
    if (f.has("XX")) return f.has("INCR") ? NIL : int(0);
    r.put(a[1], r.zsetCreate(members.length, Math.max(...members.map((m) => m.length))));
  }
  const kv = r.db.get(a[1]);
  if (!kv) return int(0);
  let added = 0;
  let updated = 0;
  let last: number | null = null;
  members.forEach((m, k) => {
    const cur = r.zsetScore(kv.value as ZsetVal, m);
    let s = scores[k];
    if (cur !== undefined && f.has("NX")) return;
    if (cur === undefined && f.has("XX")) return;
    if (cur !== undefined && f.has("INCR")) s += cur;
    if (Number.isNaN(s)) fail("ERR resulting score is not a number (NaN)");
    if (cur !== undefined && ((f.has("GT") && s <= cur) || (f.has("LT") && s >= cur))) return;
    const res = r.zsetAdd(kv, m, s);
    if (res === "added") added++;
    if (res === "updated") updated++;
    last = s;
  });
  r.changed(a[1]);
  if (f.has("INCR")) return last === null ? NIL : score(last);
  return int(f.has("CH") ? added + updated : added);
});
def("ZINCRBY key increment member", 4, "zset", "O(log N)", "Add to a score", "wm", (r, a) => {
  const by = dbl(a[2]);
  const z = zset(r, a[1], "write");
  const next = ((z && r.zsetScore(z, a[3])) ?? 0) + by;
  if (Number.isNaN(next)) return err("ERR resulting score is not a number (NaN)");
  if (!z) r.put(a[1], r.zsetCreate(1, a[3].length));
  const kv = r.db.get(a[1]);
  if (kv) r.zsetAdd(kv, a[3], next);
  r.changed(a[1]);
  return score(next);
});
def("ZSCORE key member", 3, "zset", "O(1) through the hash table", "Read a score", "", (r, a) => {
  const z = zset(r, a[1]);
  const s = z ? r.zsetScore(z, a[2]) : undefined;
  if (z?.enc === "skiplist") r.note("Redis found the score in the hash table, which leads from a name straight to its data. It didn't need the skip list, the part that keeps the order.");
  const leaf = z?.enc === "btree" ? z.tree.leafOf(a[2]) : undefined;
  if (leaf) r.note(`An index of all names told Redis which block (leaf) holds the member: number ${leaf.id}. Redis read the score there and didn't have to search the tree.`);
  return s === undefined ? NIL : score(s);
});
def("ZMSCORE key member [member ...]", -3, "zset", "O(N) members asked for", "Read several scores", "", (r, a) => {
  const z = zset(r, a[1]);
  return arr(
    a.slice(2).map((m) => {
      const s = z ? r.zsetScore(z, m) : undefined;
      return s === undefined ? NIL : score(s);
    }),
  );
});
def("ZCARD key", 2, "zset", "O(1)", "Number of members", "", (r, a) => {
  const z = zset(r, a[1]);
  return int(z ? r.zsetSize(z) : 0);
});
function zrank(r: MiniRedis, a: string[], rev: boolean): Reply {
  if (a.length > 4 || (a[3] !== undefined && up(a[3]) !== "WITHSCORE")) return err(SYNTAX);
  const z = zset(r, a[1]);
  const with_ = a[3] !== undefined;
  const items = z ? r.zsetItems(z) : [];
  const i = items.findIndex((x) => x.ele === a[2]);
  if (i === -1) return with_ ? { t: "nilarray" } : NIL;
  if (z?.enc === "btree") {
    const path: unknown[] = [];
    z.tree.rank(a[2], path as never);
    r.note(path.length > 1 ? `An index told Redis which block (leaf) holds the member. The rank is the position in that block, plus the number of members in all blocks before it. The tree keeps these counts on ${path.length - 1} level${path.length > 2 ? "s" : ""} above.` : "All members are in one block (leaf), so the position in that block is the rank.");
  }
  if (z?.enc === "skiplist") r.note("Redis read the score in the hash table. Then it went down the skip list and added up how many members each jump passes (its span). The sum gives the rank.");
  const rank = rev ? items.length - 1 - i : i;
  return with_ ? arr([int(rank), score(items[i].score)]) : int(rank);
}
def("ZRANK key member [WITHSCORE]", -3, "zset", "O(log N)", "Position from the lowest score, from 0", "", (r, a) => zrank(r, a, false));
def("ZREVRANK key member [WITHSCORE]", -3, "zset", "O(log N)", "Position from the highest score, from 0", "", (r, a) => zrank(r, a, true));
def("ZREM key member [member ...]", -3, "zset", "O(log N) per member", "Remove members", "w", (r, a) => {
  const z = zset(r, a[1], "write");
  if (!z) return int(0);
  const n = a.slice(2).filter((m) => r.zsetRemove(z, m)).length;
  if (r.zsetSize(z) === 0) r.remove(a[1]);
  r.changed(a[1]);
  return int(n);
});

interface Bound {
  v: number;
  ex: boolean;
}
function bound(s: string): Bound {
  const ex = s.startsWith("(");
  return { v: dbl(ex ? s.slice(1) : s, "ERR min or max is not a float"), ex };
}
const inRange = (s: number, lo: Bound, hi: Bound) => (lo.ex ? s > lo.v : s >= lo.v) && (hi.ex ? s < hi.v : s <= hi.v);
function withScores(items: { ele: string; score: number }[], w: boolean): Reply {
  return arr(items.flatMap((i) => (w ? [bulk(i.ele), score(i.score)] : [bulk(i.ele)])));
}
def("ZRANGE key start stop [BYSCORE] [REV] [LIMIT offset count] [WITHSCORES]", -4, "zset", "O(log N + M) for M returned", "Read a range by rank or score", "", (r, a) => {
  let by = false;
  let rev = false;
  let w = false;
  let limit: [number, number] | null = null;
  for (let i = 4; i < a.length; i++) {
    const o = up(a[i]);
    if (o === "BYSCORE") by = true;
    else if (o === "BYLEX") return err("LAB BYLEX isn't simulated here");
    else if (o === "REV") rev = true;
    else if (o === "WITHSCORES") w = true;
    else if (o === "LIMIT" && a[i + 2] !== undefined) {
      limit = [num(a[i + 1]), num(a[i + 2])];
      i += 2;
    } else return err(SYNTAX);
  }
  if (limit && !by) return err("ERR syntax error, LIMIT is only supported in combination with either BYSCORE or BYLEX");
  let items: { ele: string; score: number }[];
  if (by) {
    const [lo, hi] = rev ? [bound(a[3]), bound(a[2])] : [bound(a[2]), bound(a[3])];
    const z = zset(r, a[1]);
    items = (z ? r.zsetItems(z) : []).filter((x) => inRange(x.score, lo, hi));
    if (rev) items = items.reverse();
    if (limit) items = limit[0] < 0 ? [] : items.slice(limit[0], limit[1] < 0 ? undefined : limit[0] + limit[1]);
  } else {
    const s = num(a[2]);
    const e = num(a[3]);
    const z = zset(r, a[1]);
    items = z ? r.zsetItems(z).slice() : [];
    if (rev) items.reverse();
    const g = range(s, e, items.length);
    items = g ? items.slice(g[0], g[1] + 1) : [];
  }
  return withScores(items, w);
});
def("ZREVRANGE key start stop [WITHSCORES]", -4, "zset", "O(log N + M)", "Read a range from the highest score (ZRANGE ... REV is preferred)", "", (r, a) => {
  if (a.length > 5 || (a[4] !== undefined && up(a[4]) !== "WITHSCORES")) return err(SYNTAX);
  return COMMANDS.zrange.run(r, ["ZRANGE", a[1], a[2], a[3], "REV", ...a.slice(4)]);
});
def("ZRANGEBYSCORE key min max [WITHSCORES] [LIMIT offset count]", -4, "zset", "O(log N + M)", "Read a score range (ZRANGE ... BYSCORE is preferred)", "", (r, a) =>
  COMMANDS.zrange.run(r, ["ZRANGE", a[1], a[2], a[3], "BYSCORE", ...a.slice(4)]),
);
def("ZCOUNT key min max", 4, "zset", "O(log N)", "Count members in a score range", "", (r, a) => {
  const lo = bound(a[2]);
  const hi = bound(a[3]);
  const z = zset(r, a[1]);
  return int((z ? r.zsetItems(z) : []).filter((x) => inRange(x.score, lo, hi)).length);
});
function zpop(r: MiniRedis, a: string[], max: boolean): Reply {
  if (a.length > 3) return err(SYNTAX);
  const n = a[2] === undefined ? 1 : num(a[2], "ERR value is out of range, must be positive");
  if (n < 0) return err("ERR value is out of range, must be positive");
  const z = zset(r, a[1], "write");
  if (!z) return arr([]);
  const items = r.zsetItems(z).slice();
  const out = (max ? items.reverse() : items).slice(0, n);
  for (const x of out) r.zsetRemove(z, x.ele);
  if (r.zsetSize(z) === 0) r.remove(a[1]);
  r.changed(a[1]);
  return withScores(out, true);
}
def("ZPOPMIN key [count]", -2, "zset", "O(log N) per member", "Remove the lowest scores", "w", (r, a) => zpop(r, a, false));
def("ZPOPMAX key [count]", -2, "zset", "O(log N) per member", "Remove the highest scores", "w", (r, a) => zpop(r, a, true));
def("ZREMRANGEBYSCORE key min max", 4, "zset", "O(log N + M)", "Remove a score range", "w", (r, a) => {
  const lo = bound(a[2]);
  const hi = bound(a[3]);
  const z = zset(r, a[1], "write");
  if (!z) return int(0);
  const hit = r.zsetItems(z).filter((x) => inRange(x.score, lo, hi));
  for (const x of hit) r.zsetRemove(z, x.ele);
  if (r.zsetSize(z) === 0) r.remove(a[1]);
  r.changed(a[1]);
  return int(hit.length);
});
def("ZREMRANGEBYRANK key start stop", 4, "zset", "O(log N + M)", "Remove a rank range", "w", (r, a) => {
  const s = num(a[2]);
  const e = num(a[3]);
  const z = zset(r, a[1], "write");
  if (!z) return int(0);
  const items = r.zsetItems(z);
  const g = range(s, e, items.length);
  const hit = g ? items.slice(g[0], g[1] + 1) : [];
  for (const x of hit) r.zsetRemove(z, x.ele);
  if (r.zsetSize(z) === 0) r.remove(a[1]);
  r.changed(a[1]);
  return int(hit.length);
});

registerExt(def);

/* ----------------------------------------------------------- transactions */

const stamp = (r: MiniRedis, k: string) => {
  const kv = r.db.get(k);
  return kv ? JSON.stringify([kv.value.type, kv.expireAt, snapshot(r, k)]) : "missing";
};
function snapshot(r: MiniRedis, k: string): string {
  const v = r.db.get(k)?.value;
  if (!v) return "";
  if (v.type === "string") return v.s;
  if (v.type === "list") return r.listItems(v).join("\u0000");
  const times = [...(subTtls(v) ?? [])].flat().join("\u0000");
  if (v.type === "hash") return r.hashPairs(v as HashVal).flat().join("\u0000") + times;
  if (v.type === "set") return r.setMembers(v).join("\u0000") + times;
  if (v.type === "stream") return JSON.stringify(v, (_, x) => (typeof x === "bigint" ? String(x) : x));
  if (v.type === "zset") return r.zsetItems(v).map((i) => `${i.ele}=${i.score}`).join("\u0000");
  return JSON.stringify(v);
}
def("MULTI", 1, "transactions", "O(1)", "Start queueing a transaction", "", (r) => {
  if (r.queue) return err("ERR MULTI calls can not be nested");
  r.queue = [];
  r.queueAborted = false;
  return OK;
});
def("EXEC", 1, "transactions", "Sum of the queued commands", "Run the queued commands with nothing in between", "", (r) => {
  const q = r.queue;
  if (!q) return err("ERR EXEC without MULTI");
  r.queue = null;
  const watched = [...r.watched];
  r.watched.clear();
  if (r.queueAborted) return err("EXECABORT Transaction discarded because of previous errors.");
  if (watched.some(([k, s]) => stamp(r, k) !== s)) {
    r.note("A key that you named in WATCH has changed since then, so Redis ran none of the commands.");
    return { t: "nilarray" };
  }
  const notes: string[] = [];
  const out = q.map((argv) => {
    const res = r.call(argv);
    notes.push(...res.notes);
    return res.reply;
  });
  r.notes = notes;
  r.note("Redis ran the commands one after another, with nothing in between. If one of them fails, the others still count: Redis doesn't undo them (it has no rollback).");
  return arr(out);
});
def("DISCARD", 1, "transactions", "O(N) queued commands", "Drop the queued commands", "", (r) => {
  if (!r.queue) return err("ERR DISCARD without MULTI");
  r.queue = null;
  r.watched.clear();
  return OK;
});
def("WATCH key [key ...]", -2, "transactions", "O(1) per key", "Abort the next EXEC if these keys change", "", (r, a) => {
  if (r.queue) return err("ERR WATCH inside MULTI is not allowed");
  for (const k of a.slice(1)) if (!r.watched.has(k)) r.watched.set(k, stamp(r, k));
  return OK;
});
def("UNWATCH", 1, "transactions", "O(1)", "Forget watched keys", "", (r) => {
  r.watched.clear();
  return OK;
});

/* ----------------------------------------------------------------- server */

def("CONFIG GET|SET|REWRITE [parameter] [value]", -2, "server", "O(N) parameters", "Read or change settings", "", (r, a) => {
  const sub = up(a[1]);
  if (sub === "GET" && a.length >= 3)
    return {
      t: "map",
      v: Object.entries(r.config)
        .filter(([k]) => a.slice(2).some((p) => globMatch(p, k, true)))
        .map(([k, v]) => [bulk(k), bulk(v)]),
    };
  if (sub === "SET" && a.length >= 4 && a.length % 2 === 0) {
    for (let i = 2; i < a.length; i += 2) {
      const e = r.setConfig(a[i], a[i + 1]);
      if (e) return err(e);
    }
    r.note("The new setting applies from now on. Values that are already stored keep their form until a command changes them.");
    return OK;
  }
  if (sub === "REWRITE" && a.length === 2) return err("ERR The server is running without a config file");
  if (sub === "GET" || sub === "SET") return err(`ERR wrong number of arguments for 'config|${sub.toLowerCase()}' command`);
  return err(`ERR unknown subcommand '${a[1]}'. Try CONFIG HELP.`);
});
def("MEMORY USAGE key", -2, "server", "O(1) in 8.x: sizes are tracked", "Estimated bytes behind a key", "", (r, a) => {
  if (up(a[1]) !== "USAGE") return err(`LAB only MEMORY USAGE is simulated`);
  if (a.length < 3) return err("ERR wrong number of arguments for 'memory|usage' command");
  const kv = r.lookup(a[2], "peek");
  if (kv) r.note("This is an estimate. The lab calculates it from the sizes in the source code of Redis 8.12 and from the block sizes of its memory manager (jemalloc).");
  if (kv && ["btree", "template-listpack", "template-array"].includes(kv.value.enc)) r.note("For a value stored in this form, the number is about right, but not exact.");
  return kv ? int(r.keyMemory(kv)) : NIL;
});
def("TIME", 1, "server", "O(1)", "Server clock: seconds and microseconds", "", (r) => {
  const t = r.now();
  return bulks([String(Math.floor(t / 1000)), String(Math.floor(t % 1000) * 1000)]);
});
def("INFO [section]", -1, "server", "O(1)", "Server facts and counters (simulated ones are marked)", "", (r, a) => {
  const want = a[1]?.toLowerCase();
  const s = r.stats;
  const vol = [...r.db.values()].filter((k) => k.expireAt !== null).length;
  const sections: Record<string, string[]> = {
    server: [
      `redis_version:${BASELINE} (behaviour modelled, not a real server)`,
      "redis_mode:standalone",
      `uptime_in_seconds:${Math.floor((r.now() - r.startedAt) / 1000)}`,
      `hz:${r.config.hz}`,
    ],
    memory: [
      `lab_dataset_bytes_estimate:${r.usedMemory()}`,
      `maxmemory:${r.config.maxmemory}`,
      `maxmemory_policy:${r.policy}`,
    ],
    stats: [
      `total_commands_processed:${s.commands}`,
      `expired_keys:${s.expired}`,
      `evicted_keys:${s.evicted}`,
      `keyspace_hits:${s.hits}`,
      `keyspace_misses:${s.misses}`,
    ],
    replication: ["role:master", "connected_slaves:0"],
    keyspace: r.db.size ? [`db0:keys=${r.db.size},expires=${vol}`] : [],
  };
  const pick = want && want !== "all" && want !== "default" && want !== "everything" ? Object.keys(sections).filter((k) => k === want) : Object.keys(sections);
  return {
    t: "verbatim",
    v: pick.map((k) => `# ${k[0].toUpperCase()}${k.slice(1)}\r\n${sections[k].join("\r\n")}${sections[k].length ? "\r\n" : ""}`).join("\r\n"),
  };
});
def("HELP [command]", -1, "server", "lab only", "List what this simulator supports", "", (_, a) => {
  if (a[1]) {
    const c = COMMANDS[a[1].toLowerCase()];
    return c
      ? { t: "verbatim", v: `${c.usage}\n${c.summary}\nWork: ${c.complexity}` }
      : err(`LAB no help for '${a[1]}'`);
  }
  const groups = new Map<string, string[]>();
  for (const c of Object.values(COMMANDS)) groups.set(c.group, [...(groups.get(c.group) ?? []), c.name.toUpperCase()]);
  return { t: "verbatim", v: [...groups].map(([g, n]) => `${g}: ${n.join(" ")}`).join("\n") + "\n\nType HELP and a command, for example HELP SET, to see how to use it." };
});
