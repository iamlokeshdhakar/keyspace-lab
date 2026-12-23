/**
 * Expiry inside a value: HEXPIRE and its family for hash fields (7.4) and SEXPIRE and its family
 * for set members (8.12). Argument checks, replies and their order follow t_hash.c and t_set.c.
 */
import type { CommandSpec, Group } from "./commands";
import { arr, err, int, type Reply } from "./reply";
import { RedisError, subTtls, type KV, type MiniRedis, type SetVal, type HashVal } from "./redis";
import { parseI64 } from "./util";

type Def = (usage: string, arity: number, group: Group, complexity: string, summary: string, flags: "" | "w" | "wm", run: CommandSpec["run"]) => void;

/** SUBEXPIRE_MAX_ABS_TIME_MSEC: a time is stored in 48 bits, and commands accept a quarter of that range. */
const MAX_ABS = 0xffffffffffffn >> 2n;
const NOT_INT = "ERR value is not an integer or out of range";
const fail = (m: string): never => {
  throw new RedisError(m);
};
const count = (s: string, max: bigint, m: string): number => {
  const v = parseI64(s) ?? fail(m);
  return v < 1n || v > max ? fail(m) : Number(v);
};
const INT_MAX = 2147483647n;
const LONG_MAX = 9223372036854775807n;

interface Kind {
  type: "hash" | "set";
  word: "FIELDS" | "MEMBERS";
  num: string;
  one: string;
}
const FIELD: Kind = { type: "hash", word: "FIELDS", num: "numFields", one: "field" };
const MEMBER: Kind = { type: "set", word: "MEMBERS", num: "numMembers", one: "member" };

const has = (r: MiniRedis, v: HashVal | SetVal, n: string) =>
  v.type === "hash" ? (v.enc === "hashtable" ? v.dict.find(n) !== undefined : v.enc === "listpack" || v.enc === "listpackex" ? v.pairs.some((p) => p[0] === n) : v.tmpl.fields.includes(n)) : v.enc === "intset" ? r.setHas(v, n) : v.enc === "hashtable" ? v.dict.find(n) !== undefined : v.items.includes(n);
const size = (r: MiniRedis, v: HashVal | SetVal) => (v.type === "hash" ? r.hashSize(v) : r.setSize(v));
const drop = (r: MiniRedis, v: HashVal | SetVal, n: string) => (v.type === "hash" ? r.hashRemove(v, n) > 0 : r.setRemove(v, n));

/** parseSubkeyExpireTime */
function time(r: MiniRedis, cmd: string, s: string, unit: number, relative: boolean): number {
  const v = parseI64(s) ?? fail(NOT_INT);
  if (v < 0n) fail("ERR invalid expire time, must be >= 0");
  const base = relative ? BigInt(Math.floor(r.now())) : 0n;
  const ms = v * BigInt(unit);
  if (ms > MAX_ABS - base) fail(`ERR invalid expire time in '${cmd.toLowerCase()}' command`);
  return Number(ms + base);
}

function finish(r: MiniRedis, key: string, kv: KV): void {
  if (size(r, kv.value as HashVal | SetVal) === 0) {
    r.remove(key);
    r.note("Nothing was left, so Redis deleted the key too.");
  }
  r.changed(key);
}

/** hexpireGenericCommand and sexpireGenericCommand */
function expire(k: Kind, unit: number, relative: boolean) {
  return (r: MiniRedis, a: string[]): Reply => {
    const val = r.typed(a[1], k.type, "write");
    const when = time(r, a[0], a[2], unit, relative);
    let names: string[] | null = null;
    const flags = new Set<string>();
    for (let i = 3; i < a.length; i++) {
      const o = a[i].toUpperCase();
      if (o === k.word) {
        if (names) return err(`ERR ${k.word} keyword specified multiple times`);
        if (i >= a.length - 2) return err(`ERR ${k.word} requires at least ${k.num.toLowerCase()} and one ${k.one} argument`);
        const n = count(a[i + 1], INT_MAX, `ERR Parameter \`${k.num}\` should be greater than 0`);
        if (n > a.length - i - 2) return err("ERR wrong number of arguments");
        names = a.slice(i + 2, i + 2 + n);
        i += 1 + n;
      } else if (["NX", "XX", "GT", "LT"].includes(o)) flags.add(o);
      else return err(`ERR unknown argument: ${a[i]}`);
    }
    if (!names) return err(`ERR missing ${k.word} argument`);
    if (flags.size > 1) return err("ERR Multiple condition flags specified");
    const kv = r.db.get(a[1]);
    if (!val || !kv) return arr(names.map(() => int(-2)));
    // A hash is converted before its fields are looked at, a set only when a time is really stored.
    if (k.type === "hash") r.makeExpirable(kv);
    const out = names.map((n) => {
      const v = kv.value as HashVal | SetVal;
      if (!has(r, v, n) || (k.type === "set" && r.memberExpired(v, n))) return -2;
      const cur = subTtls(v)?.get(n);
      if (flags.has("NX") && cur !== undefined) return 0;
      if (flags.has("XX") && cur === undefined) return 0;
      if (flags.has("GT") && (cur === undefined || when <= cur)) return 0;
      if (flags.has("LT") && cur !== undefined && when >= cur) return 0;
      if (when <= r.now()) {
        drop(r, v, n);
        r.note(`The time you gave is already over, so Redis deleted "${n}" at once.`);
        return 2;
      }
      r.setMemberExpiry(kv, n, when);
      return 1;
    });
    if (flags.has("GT") && out.includes(0)) r.note(`GT only accepts a later time than before. A ${k.one} without an end time counts as one that lives forever, so no time is later, and Redis changed nothing there.`);
    if (out.some((x) => x > 0)) finish(r, a[1], kv);
    return arr(out.map((x) => int(x)));
  };
}

/** The shared tail of HTTL, HPERSIST, STTL and SPERSIST. */
function block(k: Kind, a: string[]): string[] {
  if (a[2].toUpperCase() !== k.word) fail(`ERR Mandatory argument ${k.word} is missing or not at the right position`);
  const n = count(a[3], LONG_MAX, `ERR Number of ${k.word.toLowerCase()} must be a positive integer`);
  if (n !== a.length - 4) fail(`ERR The \`${k.num.toLowerCase()}\` parameter must match the number of arguments`);
  return a.slice(4);
}
function ttl(k: Kind, unit: number, relative: boolean) {
  return (r: MiniRedis, a: string[]): Reply => {
    const v = r.typed(a[1], k.type);
    const base = relative ? r.now() : 0;
    return arr(
      block(k, a).map((n) => {
        if (!v || !has(r, v, n) || r.memberExpired(v, n)) return int(-2);
        const t = subTtls(v)?.get(n);
        return int(t === undefined ? -1 : unit === 1000 ? Math.floor((t + 999 - base) / 1000) : t - base);
      }),
    );
  };
}
function persist(k: Kind) {
  return (r: MiniRedis, a: string[]): Reply => {
    const v = r.typed(a[1], k.type, "write");
    const kv = r.db.get(a[1]);
    const out = block(k, a).map((n) => {
      if (!v || !kv || !has(r, v, n) || r.memberExpired(v, n)) return -2;
      if (subTtls(v)?.get(n) === undefined) return -1;
      r.setMemberExpiry(kv, n, null);
      return 1;
    });
    if (out.includes(1)) {
      r.note(`The end time is gone. The value keeps the form ${v?.enc}, which has room for such times.`);
      r.changed(a[1]);
    }
    return arr(out.map((x) => int(x)));
  };
}

/** saddexCommand */
function saddex(r: MiniRedis, a: string[]): Reply {
  let when: number | null = null;
  let kind = "";
  let cond = "";
  let members: string[] | null = null;
  const TWICE = "ERR Only one of EX, PX, EXAT, PXAT or KEEPTTL arguments can be specified";
  for (let i = 2; i < a.length; i++) {
    const o = a[i].toUpperCase();
    if (o === "MEMBERS") {
      if (members) return err("ERR MEMBERS keyword specified multiple times");
      if (a[i + 1] === undefined) return err("ERR wrong number of arguments for 'saddex' command");
      const n = count(a[i + 1], INT_MAX, "ERR invalid number of members");
      if (i + 2 + n > a.length) return err("ERR wrong number of arguments");
      members = a.slice(i + 2, i + 2 + n);
      i += 1 + n;
    } else if (["EX", "PX", "EXAT", "PXAT"].includes(o)) {
      if (kind) return err(TWICE);
      if (a[i + 1] === undefined) return err("ERR missing expire time");
      kind = o;
      when = time(r, a[0], a[++i], o.startsWith("EX") ? 1000 : 1, !o.endsWith("AT"));
    } else if (o === "KEEPTTL") {
      if (kind) return err(TWICE);
      kind = o;
    } else if (o === "MXX" || o === "MNX") {
      if (cond) return err("ERR Only one of MXX or MNX arguments can be specified");
      cond = o;
    } else return err(`ERR unknown argument: ${a[i]}`);
  }
  if (!members) return err("ERR missing MEMBERS argument");
  let v = r.typed(a[1], "set", "write");
  if (v && r.dropExpired(a[1])) v = r.typed(a[1], "set", "write");
  const found = members.filter((m) => v && r.setHas(v, m)).length;
  if ((cond === "MXX" && found !== members.length) || (cond === "MNX" && found > 0)) {
    r.note(`${cond === "MXX" ? "MXX changes the set only if all of these members are already in it" : "MNX changes the set only if none of these members is in it yet"}. That wasn't so, and Redis changed nothing.`);
    return int(0);
  }
  let changed = 0;
  if (when !== null && when <= r.now()) {
    const kv = r.db.get(a[1]);
    if (v && kv) {
      for (const m of members) if (r.setRemove(v, m)) changed++;
      if (changed) finish(r, a[1], kv);
    }
    r.note("The time you gave is already over. So Redis deleted the members that were in the set, and added none.");
    return int(changed ? 1 : 0);
  }
  const kv = v ? (r.db.get(a[1]) as KV) : r.put(a[1], r.setCreate(members[0], members.length));
  if (when !== null) r.makeExpirable(kv);
  for (const m of members) {
    const cur = subTtls(kv.value)?.get(m) ?? null;
    const res = r.setAdd(kv.value as SetVal, m);
    kv.value = res.set;
    const move = when !== null ? cur !== when : cur !== null && kind !== "KEEPTTL";
    if (move) r.setMemberExpiry(kv, m, when);
    if (res.added || move) changed++;
  }
  if (changed) r.changed(a[1]);
  return int(changed ? 1 : 0);
}

/** The STORE commands start by deleting what has expired in their sources. */
export function sweepSources(r: MiniRedis, keys: string[]): void {
  for (const k of new Set(keys)) if (r.typed(k, "set")) r.dropExpired(k);
}
/** The expiry each stored member gets: the nearest for SINTERSTORE, the furthest for SUNIONSTORE, the first set's for SDIFFSTORE. */
export function storeTtls(r: MiniRedis, op: "inter" | "union" | "diff", keys: string[], members: string[]): [string, number][] {
  const maps = (op === "diff" ? keys.slice(0, 1) : keys).map((k) => subTtls(r.db.get(k)?.value ?? { type: "set", enc: "intset", ints: [] })).filter((m) => m !== undefined);
  return members.flatMap((m): [string, number][] => {
    const times = maps.map((t) => t.get(m)).filter((t) => t !== undefined);
    return times.length ? [[m, op === "union" ? Math.max(...times) : Math.min(...times)]] : [];
  });
}

export function memberTtlCommands(def: Def, newer: Set<string>): void {
  for (const k of [FIELD, MEMBER]) {
    const [p, group, thing] = k.type === "hash" ? (["H", "hash", "fields"] as const) : (["S", "set", "members"] as const);
    const tail = `${k.word} count ${k.one} [${k.one} ...]`;
    const add = (name: string, ...rest: [string, number, string, string, "" | "w" | "wm", CommandSpec["run"]]) => {
      newer.add(name.toLowerCase());
      def(`${name} ${rest[0]}`, rest[1], group, rest[2], rest[3], rest[4], rest[5]);
    };
    for (const [ms, at] of [[false, false], [true, false], [false, true], [true, true]]) {
      const name = `${p}${ms ? "P" : ""}EXPIRE${at ? "AT" : ""}`;
      const arg = at ? (ms ? "unix-ms" : "unix-seconds") : ms ? "milliseconds" : "seconds";
      add(name, `key ${arg} [NX|XX|GT|LT] ${tail}`, -6, `O(N) ${thing} named`, `Give ${thing} their own expiry${at ? " at a Unix time" : ""}`, "w", expire(k, ms ? 1 : 1000, !at));
      const read = at ? `${p}${ms ? "P" : ""}EXPIRETIME` : `${p}${ms ? "P" : ""}TTL`;
      add(read, `key ${tail}`, -5, `O(N) ${thing} named`, at ? `When ${thing} expire, as a Unix time` : `Time left per ${k.one}: -1 means no expiry, -2 means not there`, "", ttl(k, ms ? 1 : 1000, !at));
    }
    add(`${p}PERSIST`, `key ${tail}`, -5, `O(N) ${thing} named`, `Remove the expiry of ${thing}`, "w", persist(k));
  }
  newer.add("saddex");
  def("SADDEX key [MNX|MXX] [EX s|PX ms|EXAT t|PXAT t|KEEPTTL] MEMBERS count member [member ...]", -5, "set", "O(N) members named", "Add members and set their expiry in one step", "wm", saddex);
}
