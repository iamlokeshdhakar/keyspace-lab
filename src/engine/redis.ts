/**
 * MiniRedis: an in-browser model of the parts of Redis the labs teach.
 *
 * What is modelled closely: command replies and errors, encodings and the thresholds that
 * change them, SDS growth, listpack and intset sizes, dict resizing, skip list and B+ tree structure,
 * lazy expiry (of keys, hash fields and set members), and the eviction pool. What is not: networking, threads, persistence and the
 * exact bytes a real allocator returns. See docs/ACCURACY.md.
 */
import { compareFields, DICT_EXPIRE_META, EXPIRE_META, LISTPACK_EX, placeByExpiry, sameFields, templateBytes, type HashTemplate, type Ttls } from "./compact";
import { Dict } from "./dict";
import { Evictor, LFU_INIT_VAL, lfuDecayed, lfuLogIncr, POLICIES, type EvictMeta, type Policy } from "./evict";
import { err, type Reply } from "./reply";
import {
  DICT_ENTRY_NO_VALUE,
  DICT_STRUCT,
  fitsEmbedded,
  intsetWidth,
  kvobjBase,
  lpBytes,
  lpEntry,
  QUICKLIST_NODE,
  QUICKLIST_STRUCT,
  sdsNew,
  sizeClass,
  type Sds,
} from "./sizes";
import { SkipList, type SkipNode } from "./skiplist";
import { makeRng, parseI64, splitArgs } from "./util";
import { ZTree } from "./zbtree";
import { COMMANDS, KNOWN_NOT_SIMULATED, NEWER_THAN_70, type CommandSpec } from "./commands";
import { streamParts, type StreamVal } from "./ext/stream-model";

export const BASELINE = "8.12.2";
/** Profile "7.0" exists so the parity test can compare against an installed Redis 7.0 server. */
export type Profile = "8.12" | "7.0";

export type StringVal = { type: "string"; enc: "int" | "embstr" | "raw"; s: string; sds: Sds | null };
export type QuickNode = string[];
export type ListVal =
  | { type: "list"; enc: "listpack"; items: string[] }
  | { type: "list"; enc: "quicklist"; nodes: QuickNode[] };
export type HashVal =
  | { type: "hash"; enc: "listpack"; pairs: [string, string][] }
  /** Once a field has had an expiry: the same pairs with a time each, nearest first. */
  | { type: "hash"; enc: "listpackex"; pairs: [string, string][]; ttl: Ttls }
  | { type: "hash"; enc: "hashtable"; dict: Dict<string>; ttl?: Ttls }
  /** Compact hashes: the names live in a shared template, and only the values are here, in its order. */
  | { type: "hash"; enc: "template-listpack"; tmpl: HashTemplate; values: string[] }
  | { type: "hash"; enc: "template-array"; tmpl: HashTemplate; values: string[] };
export type SetVal =
  | { type: "set"; enc: "intset"; ints: bigint[]; /** Bytes per number. It never shrinks, even when the biggest number is removed. */ width?: number }
  | { type: "set"; enc: "listpack"; items: string[] }
  | { type: "set"; enc: "listpackex"; items: string[]; ttl: Ttls }
  | { type: "set"; enc: "hashtable"; dict: Dict<null>; ttl?: Ttls };
export type ZsetVal =
  | { type: "zset"; enc: "listpack"; items: { ele: string; score: number }[] }
  | { type: "zset"; enc: "btree"; tree: ZTree }
  /** What releases before 8.12 used, kept for the 7.0 profile and the side by side labs. */
  | { type: "zset"; enc: "skiplist"; zsl: SkipList; dict: Dict<SkipNode> };
export type Value = StringVal | ListVal | HashVal | SetVal | ZsetVal | StreamVal;
export type ValueType = Value["type"];

export interface KV extends EvictMeta {
  value: Value;
}

export interface MemoryPart {
  label: string;
  requested: number;
  allocated: number;
}

export class RedisError extends Error {}
export const WRONGTYPE = "WRONGTYPE Operation against a key holding the wrong kind of value";

const CONFIG_DEFAULTS: Record<string, string> = {
  "hash-max-listpack-entries": "512",
  "hash-max-listpack-value": "64",
  "hash-min-template-entries": "0",
  "hash-max-template-entries": "0",
  "list-max-listpack-size": "-2",
  "list-compress-depth": "0",
  "set-max-intset-entries": "512",
  "set-max-listpack-entries": "128",
  "set-max-listpack-value": "64",
  "zset-max-listpack-entries": "128",
  "zset-max-listpack-value": "64",
  "hll-sparse-max-bytes": "3000",
  "stream-node-max-bytes": "4096",
  "stream-node-max-entries": "100",
  maxmemory: "0",
  "maxmemory-policy": "noeviction",
  "maxmemory-samples": "5",
  "lfu-log-factor": "10",
  "lfu-decay-time": "1",
  "active-expire-effort": "1",
  hz: "10",
  appendonly: "no",
  appendfsync: "everysec",
  save: "3600 1 300 100 60 10000",
  databases: "16",
  "io-threads": "1",
};
/** Settings the simulator honours. The rest can be read but not changed here. */
const CONFIG_WRITABLE = new Set([
  "hash-max-listpack-entries",
  "hash-max-listpack-value",
  "hash-min-template-entries",
  "hash-max-template-entries",
  "list-max-listpack-size",
  "set-max-intset-entries",
  "set-max-listpack-entries",
  "set-max-listpack-value",
  "zset-max-listpack-entries",
  "zset-max-listpack-value",
  "hll-sparse-max-bytes",
  "stream-node-max-bytes",
  "stream-node-max-entries",
  "maxmemory",
  "maxmemory-policy",
  "maxmemory-samples",
  "lfu-log-factor",
  "lfu-decay-time",
]);

export interface ExecResult {
  argv: string[];
  spec: CommandSpec | null;
  reply: Reply;
  /** Plain-language notes on what changed inside, in order. */
  notes: string[];
}

export interface RedisOptions {
  profile?: Profile;
  now?: () => number;
  seed?: number;
  config?: Record<string, string>;
  /** Store large sorted sets as a skip list, as releases up to 8.10 did. The 7.0 profile always does. */
  skiplist?: boolean;
}

export class MiniRedis {
  readonly profile: Profile;
  readonly skiplist: boolean;
  now: () => number;
  rng: () => number;
  db = new Map<string, KV>();
  config: Record<string, string>;
  evictor = new Evictor();
  notes: string[] = [];
  startedAt: number;
  stats = { commands: 0, hits: 0, misses: 0, expired: 0, evicted: 0 };
  dirty = 0;
  /** Set while MULTI is open. */
  queue: string[][] | null = null;
  queueAborted = false;
  watched = new Map<string, string>();
  private seed: number;

  constructor(opts: RedisOptions = {}) {
    this.profile = opts.profile ?? "8.12";
    this.skiplist = opts.skiplist ?? this.profile === "7.0";
    this.now = opts.now ?? (() => Date.now());
    this.seed = opts.seed ?? 42;
    this.rng = makeRng(this.seed);
    this.config = { ...this.defaults(), ...opts.config };
    this.startedAt = this.now();
  }

  private defaults(): Record<string, string> {
    return Object.fromEntries(Object.entries(CONFIG_DEFAULTS).filter(([k]) => this.profile !== "7.0" || !k.includes("-template-")));
  }

  reset(): void {
    this.db.clear();
    this.config = this.defaults();
    this.evictor = new Evictor();
    this.stats = { commands: 0, hits: 0, misses: 0, expired: 0, evicted: 0 };
    this.dirty = 0;
    this.queue = null;
    this.watched.clear();
    this.rng = makeRng(this.seed);
    this.startedAt = this.now();
  }

  cfg(name: string): number {
    return Number(this.config[name]);
  }

  get policy(): Policy {
    return this.config["maxmemory-policy"] as Policy;
  }

  note(text: string): void {
    if (!this.notes.includes(text)) this.notes.push(text);
  }

  setConfig(name: string, value: string): string | null {
    const n = name.toLowerCase();
    if (!(n in this.defaults())) return `ERR Unknown option or number of arguments for CONFIG SET - '${name}'`;
    if (!CONFIG_WRITABLE.has(n)) return `ERR '${n}' has no effect in this simulator, so the lab doesn't let you change it`;
    if (n === "maxmemory-policy") {
      if (!(POLICIES as readonly string[]).includes(value))
        return `ERR CONFIG SET failed (possibly related to argument '${name}') - argument(s) must be one of the following: ${POLICIES.join(", ")}`;
    } else if (n === "maxmemory") {
      const m = /^(\d+)(b|k|kb|m|mb|g|gb)?$/i.exec(value);
      if (!m) return `ERR CONFIG SET failed (possibly related to argument '${name}') - argument must be a memory value`;
      const unit = (m[2] ?? "b").toLowerCase();
      const mult = { b: 1, k: 1000, kb: 1024, m: 1e6, mb: 1048576, g: 1e9, gb: 1073741824 }[unit] as number;
      value = String(Number(m[1]) * mult);
    } else {
      const v = parseI64(value);
      if (v === null || (v < 0n && n !== "list-max-listpack-size"))
        return `ERR CONFIG SET failed (possibly related to argument '${name}') - argument couldn't be parsed into an integer`;
    }
    this.config[n] = value;
    return null;
  }

  /** Runs one line as typed at a prompt. */
  exec(line: string): ExecResult {
    const argv = splitArgs(line);
    if (argv === null) return { argv: [], spec: null, reply: err("Invalid argument(s)"), notes: [] };
    return this.call(argv);
  }

  /** processCommand and call, reduced to: look up, check arity, make room, run, or queue inside MULTI. */
  call(argv: string[]): ExecResult {
    this.notes = [];
    if (argv.length === 0) return { argv, spec: null, reply: err(""), notes: [] };
    const name = argv[0].toLowerCase();
    const spec = this.profile === "7.0" && NEWER_THAN_70.has(name) ? null : (COMMANDS[name] ?? null);
    const done = (reply: Reply): ExecResult => ({ argv, spec, reply, notes: this.notes });

    if (!spec) {
      if (this.queue) this.queueAborted = true;
      if (KNOWN_NOT_SIMULATED.has(name))
        return done(err(`LAB '${argv[0]}' is a real Redis command that this simulator doesn't implement. Type HELP for the list it does.`));
      const args = argv.slice(1).map((a) => `'${a}' `).join("").slice(0, 128);
      return done(
        err(`ERR unknown command '${argv[0].slice(0, 128)}'${argv.length > 1 ? `, with args beginning with: ${args}` : ""}`.trimEnd()),
      );
    }
    if ((spec.arity > 0 && argv.length !== spec.arity) || argv.length < -spec.arity) {
      if (this.queue) this.queueAborted = true;
      return done(err(`ERR wrong number of arguments for '${name}' command`));
    }
    if (this.queue && !["exec", "discard", "multi", "watch"].includes(name)) {
      this.queue.push(argv);
      return done({ t: "status", v: "QUEUED" });
    }
    this.stats.commands++;
    try {
      if (this.cfg("maxmemory") > 0 && !this.performEvictions() && spec.denyoom)
        return done(err("OOM command not allowed when used memory > 'maxmemory'."));
      return done(spec.run(this, argv));
    } catch (e) {
      if (e instanceof RedisError) return done(err(e.message));
      throw e;
    }
  }

  /* ------------------------------------------------------------ keyspace */

  /** lookupKey with expireIfNeeded: an expired key is deleted when somebody touches it. The last millisecond still counts. */
  lookup(key: string, mode: "read" | "write" | "peek" = "read"): KV | undefined {
    let kv = this.db.get(key);
    if (kv && kv.expireAt !== null && this.now() > kv.expireAt) {
      this.db.delete(key);
      this.stats.expired++;
      this.note(`The time of "${key}" was over. Redis noticed that when this command asked for the key, and deleted it only now. This is called lazy expiration.`);
      kv = undefined;
    }
    if (mode === "peek") return kv;
    if (mode === "read") {
      if (kv) this.stats.hits++;
      else this.stats.misses++;
    }
    if (kv) this.touch(kv);
    return kv;
  }

  touch(kv: KV): void {
    if (this.policy.endsWith("lfu")) {
      const f = lfuDecayed(kv.freq, kv.ldt, this.now(), this.cfg("lfu-decay-time"));
      kv.freq = lfuLogIncr(f, this.cfg("lfu-log-factor"), this.rng());
      kv.ldt = Math.floor(this.now() / 60000);
    } else if (!this.policy.endsWith("lrm")) kv.lru = this.now();
  }

  typed<T extends ValueType>(key: string, type: T, mode: "read" | "write" = "read"): Extract<Value, { type: T }> | null {
    const kv = this.lookup(key, mode);
    if (!kv) return null;
    if (kv.value.type !== type) throw new RedisError(WRONGTYPE);
    return kv.value as Extract<Value, { type: T }>;
  }

  put(key: string, value: Value, keepTtl = false): KV {
    const old = this.db.get(key);
    const kv: KV = {
      key,
      value,
      lru: this.now(),
      freq: old?.freq ?? LFU_INIT_VAL,
      ldt: Math.floor(this.now() / 60000),
      expireAt: keepTtl ? (old?.expireAt ?? null) : null,
    };
    this.db.set(key, kv);
    this.dirty++;
    return kv;
  }

  remove(key: string): boolean {
    if (!this.lookup(key, "peek")) return false;
    this.db.delete(key);
    this.dirty++;
    return true;
  }

  changed(key: string): void {
    this.dirty++;
    const kv = this.db.get(key);
    if (kv && this.policy.endsWith("lrm")) kv.lru = this.now();
  }

  /** One pass of active expiry over a sample of volatile keys (the slow cycle in expire.c). */
  activeExpire(sampleSize = 20): { sampled: string[]; expired: string[] } {
    const volatile = [...this.db.values()].filter((k) => k.expireAt !== null);
    const start = volatile.length > sampleSize ? Math.floor(this.rng() * volatile.length) : 0;
    const sampled = Array.from({ length: Math.min(sampleSize, volatile.length) }, (_, i) => volatile[(start + i) % volatile.length]);
    const expired = sampled.filter((k) => (k.expireAt as number) < this.now());
    for (const k of expired) {
      this.db.delete(k.key);
      this.stats.expired++;
    }
    return { sampled: sampled.map((k) => k.key), expired: expired.map((k) => k.key) };
  }

  /** activeSubexpiresCycle: fields and members are found by time, not by sampling. */
  activeSubexpire(budget = Infinity): { key: string; name: string }[] {
    const due = [...this.db.values()].flatMap((kv) => [...(subTtls(kv.value) ?? [])].filter(([, t]) => t < this.now()).map(([name, t]) => ({ key: kv.key, name, t })));
    due.sort((a, b) => a.t - b.t);
    const out = due.slice(0, budget);
    for (const d of out) this.dropMember(d.key, d.name);
    return out.map(({ key, name }) => ({ key, name }));
  }

  /* ------------------------------------------------- expiry inside a value */

  /** A field or member is expired once its time is strictly in the past. */
  memberExpired(v: HashVal | SetVal, name: string): boolean {
    const t = subTtls(v)?.get(name);
    return t !== undefined && t < this.now();
  }

  /** Deletes one expired field or member, and the key when nothing is left. */
  private dropMember(key: string, name: string): void {
    const v = this.db.get(key)?.value;
    if (!v || (v.type !== "hash" && v.type !== "set")) return;
    if (v.type === "hash") this.hashRemove(v, name);
    else this.setRemove(v, name);
    this.stats.expired++;
    if ((v.type === "hash" ? this.hashSize(v) : this.setSize(v)) > 0) return;
    this.db.delete(key);
    this.note(`Nothing was left in "${key}", so Redis deleted the key too.`);
  }

  /** Lazy expiration inside a value: the names a command touches, or everything that is due. */
  dropExpired(key: string, names?: string[]): boolean {
    const v = this.db.get(key)?.value;
    if (!v || (v.type !== "hash" && v.type !== "set")) return false;
    const gone = (names ?? [...(subTtls(v)?.keys() ?? [])]).filter((n, i, all) => all.indexOf(n) === i && this.memberExpired(v, n));
    if (gone.length) this.note(`${gone.map((g) => `"${g}"`).join(", ")} had reached the end of ${gone.length > 1 ? "their" : "its"} time, so this command deleted ${gone.length > 1 ? "them" : "it"} first.`);
    for (const g of gone) this.dropMember(key, g);
    return gone.length > 0;
  }

  /** Sets or, with null, clears the expiry of a name that is there. Converts the value first when it has no room for one. */
  setMemberExpiry(kv: KV, name: string, when: number | null): void {
    this.makeExpirable(kv);
    const v = kv.value as HashVal | SetVal;
    if (v.enc === "listpackex" && v.type === "hash") placeByExpiry(v.pairs, (p) => p[0], v.ttl, v.pairs.findIndex((p) => p[0] === name), when);
    else if (v.enc === "listpackex") placeByExpiry((v as Extract<SetVal, { enc: "listpackex" }>).items, (m) => m, v.ttl, (v as Extract<SetVal, { enc: "listpackex" }>).items.indexOf(name), when);
    else if (v.enc === "hashtable" && v.ttl) {
      if (when === null) v.ttl.delete(name);
      else v.ttl.set(name, when);
    }
  }

  /** hashTypeSetExInit and setTypeConvertToExpireEncoding */
  makeExpirable(kv: KV): void {
    const v = kv.value as HashVal | SetVal;
    if (v.enc === "listpackex" || (v.enc === "hashtable" && v.ttl)) return;
    const small = this.cfg(v.type === "hash" ? "hash-max-listpack-entries" : "set-max-listpack-entries");
    if (v.enc === "hashtable") {
      v.ttl = new Map();
      this.note("The hash table can now store expiry times. That needs some more bytes at its start (the header), and 16 more for each entry that has a time.");
    } else if (v.type === "hash") {
      const pairs = this.hashPairs(v).map(([f, x]) => [f, x] as [string, string]);
      if (v.enc === "listpack" || pairs.length <= small) kv.value = { type: "hash", enc: "listpackex", pairs, ttl: new Map() };
      else {
        const dict = this.newDict<string>(pairs.length);
        for (const [f, x] of pairs) dict.set(f, x);
        kv.value = { type: "hash", enc: "hashtable", dict, ttl: new Map() };
      }
      this.note(`${v.enc === "listpack" ? "" : "A compact hash can't store expiry times. "}Redis changed the hash to the form ${kv.value.enc}, which has ${kv.value.enc === "listpackex" ? "a place for an expiry time after every value" : "room for expiry times"}. It won't change back.`);
    } else {
      const items = this.setMembers(v).slice();
      if (items.length <= small) kv.value = { type: "set", enc: "listpackex", items, ttl: new Map() };
      else {
        const dict = this.newDict<null>(items.length);
        for (const m of items) dict.set(m, null);
        kv.value = { type: "set", enc: "hashtable", dict, ttl: new Map() };
      }
      this.note(`Redis changed the set from the form ${v.enc} to the form ${kv.value.enc}, which has ${kv.value.enc === "listpackex" ? "a place for an expiry time after every member" : "room for expiry times"}. It won't change back.`);
    }
  }

  performEvictions(): boolean {
    const max = this.cfg("maxmemory");
    while (this.usedMemory() > max) {
      const v = this.evictor.pick(this.db, this.policy, {
        now: this.now(),
        samples: this.cfg("maxmemory-samples"),
        decay: this.cfg("lfu-decay-time"),
        rng: this.rng,
      });
      if (v.key === null) return false;
      this.db.delete(v.key);
      this.stats.evicted++;
      this.note(`Redis was over its memory limit (maxmemory), so it deleted "${v.key}" to make room. This is called eviction. The policy ${this.policy} chose the key.`);
    }
    return true;
  }

  /* ------------------------------------------------------------- strings */

  makeString(key: string, s: string): StringVal {
    if (s.length <= 20 && parseI64(s) !== null) {
      this.note(`"${s}" is a whole number, so Redis stores it as a number and not as text. It fits into the 8 bytes that otherwise hold a memory address (a pointer). This form is called int.`);
      return { type: "string", enc: "int", s, sds: null };
    }
    const embedded = this.profile === "7.0" ? s.length <= 44 : fitsEmbedded(key.length, s.length);
    if (embedded) {
      this.note(
        this.profile === "7.0"
          ? "The value is at most 44 bytes: object and string share one allocation (embstr)."
          : `Key and value fit into one block of memory together. They need ${23 + key.length + s.length} bytes, and up to 64 are allowed. (17 describe the value, ${key.length} + 2 are for the key, and ${s.length} + 4 are for the text.) This form is called embstr.`,
      );
      return { type: "string", enc: "embstr", s, sds: null };
    }
    this.note(`The text gets its own block of memory. Together with its key it would need ${23 + key.length + s.length} bytes, and only up to 64 fit into one shared block. This form is called raw.`);
    return { type: "string", enc: "raw", s, sds: sdsNew(s.length) };
  }

  /** dbUnshareStringValue: any in-place edit needs a standalone SDS first. */
  makeRaw(v: StringVal): Sds {
    if (v.enc !== "raw" || !v.sds) {
      this.note(`Redis can't change a text in the form ${v.enc} directly. So it first copied the value into its own block of memory (the form called raw).`);
      v.enc = "raw";
      v.sds = sdsNew(v.s.length);
    }
    return v.sds;
  }

  /* --------------------------------------------------------------- lists */

  nodeLimit(bytes: number, count: number): boolean {
    const fill = this.cfg("list-max-listpack-size");
    if (fill >= 0) return bytes > 8192 || count > Math.max(1, fill);
    return bytes > [4096, 8192, 16384, 32768, 65536][Math.min(4, -fill - 1)];
  }

  listItems(l: ListVal): string[] {
    return l.enc === "listpack" ? l.items : l.nodes.flat();
  }

  listPush(l: ListVal, v: string, where: "head" | "tail"): void {
    if (l.enc === "listpack") {
      if (where === "head") l.items.unshift(v);
      else l.items.push(v);
      return;
    }
    const node = where === "head" ? l.nodes[0] : l.nodes[l.nodes.length - 1];
    if (node && !this.nodeLimit(lpBytes(node) + v.length + 8, node.length + 1)) {
      if (where === "head") node.unshift(v);
      else node.push(v);
    } else {
      if (where === "head") l.nodes.unshift([v]);
      else l.nodes.push([v]);
      this.note(`The ${where === "head" ? "first" : "last"} block (node) of the list is full, so Redis added a new one.`);
    }
  }

  /** listTypeTryConversionAppend */
  listGrow(kv: KV, adding: string[]): void {
    const l = kv.value as ListVal;
    if (l.enc !== "listpack") return;
    const bytes = lpBytes(l.items) + adding.reduce((n, a) => n + a.length, 0);
    if (this.profile === "7.0" || this.nodeLimit(bytes, l.items.length + adding.length)) {
      kv.value = { type: "list", enc: "quicklist", nodes: l.items.length ? [l.items] : [] };
      if (this.profile !== "7.0")
        this.note("The list would get too big for one block (the limit is list-max-listpack-size). So Redis changed it to a quicklist, a chain of blocks (listpacks).");
    }
  }

  /** listTypeTryConvertQuicklist with shrinking = 1: only below half the limit, to avoid flapping. */
  listShrink(kv: KV): void {
    const l = kv.value as ListVal;
    if (l.enc !== "quicklist" || this.profile === "7.0") return;
    l.nodes = l.nodes.filter((n) => n.length > 0);
    if (l.nodes.length !== 1) return;
    const fill = this.cfg("list-max-listpack-size");
    const n = l.nodes[0];
    const ok =
      fill >= 0
        ? n.length <= Math.floor(Math.max(1, fill) / 2)
        : lpBytes(n) <= [4096, 8192, 16384, 32768, 65536][Math.min(4, -fill - 1)] / 2;
    if (ok) {
      kv.value = { type: "list", enc: "listpack", items: n };
      this.note("Only one block is left, and it is at most half full. So Redis stores the list as one single block again (a listpack).");
    }
  }

  /** Writes back a full item array after a middle edit, keeping node boundaries where possible. */
  listReplace(kv: KV, items: string[]): void {
    const l = kv.value as ListVal;
    if (l.enc === "listpack") {
      l.items = items;
      return;
    }
    const nodes: QuickNode[] = [];
    for (const it of items) {
      const last = nodes[nodes.length - 1];
      if (last && !this.nodeLimit(lpBytes(last) + it.length + 8, last.length + 1)) last.push(it);
      else nodes.push([it]);
    }
    l.nodes = nodes;
  }

  /* -------------------------------------------------------------- hashes */

  /** hashTypeConvert: up from a listpack, keeping any expiry times. */
  hashConvert(kv: KV, why: string, hint = 0): void {
    const h = kv.value as HashVal;
    if (h.enc === "template-listpack") {
      kv.value = { ...h, enc: "template-array" };
      this.note(`${why}. So the values are no longer packed into one block: Redis now keeps each of them as its own text. The shared field names stay where they were.`);
      return;
    }
    if (h.enc !== "listpack" && h.enc !== "listpackex") return;
    const dict = this.newDict<string>(Math.max(h.pairs.length, hint));
    for (const [f, v] of h.pairs) dict.set(f, v);
    kv.value = { type: "hash", enc: "hashtable", dict, ...(h.enc === "listpackex" ? { ttl: h.ttl } : {}) };
    this.note(`${why}. So Redis changed the hash from one block (a listpack) to a hash table, which finds any field quickly. It never changes back.`);
  }

  hashGet(h: HashVal, f: string): string | undefined {
    if (this.memberExpired(h, f)) return undefined;
    if (h.enc === "listpack" || h.enc === "listpackex") return h.pairs.find((p) => p[0] === f)?.[1];
    if (h.enc === "hashtable") return h.dict.find(f)?.val;
    return h.values[h.tmpl.fields.indexOf(f)];
  }

  /** HSET with any number of pairs. A compact hash changes its template once for all of them. Returns how many were new. */
  hashSetAll(kv: KV, pairs: [string, string][]): number {
    let h = kv.value as HashVal;
    if (h.enc !== "template-listpack" && h.enc !== "template-array") return pairs.filter(([f, v]) => this.hashSet(kv, f, v)).length;
    const maxV = this.cfg("hash-max-listpack-value");
    if (h.enc === "template-listpack" && pairs.some((p) => p[1].length > maxV)) this.hashConvert(kv, `A value is longer than ${maxV} bytes (the limit is hash-max-listpack-value)`);
    h = kv.value as Extract<HashVal, { tmpl: HashTemplate }>;
    const added = new Map<string, string>();
    for (const [f, v] of pairs) {
      const i = h.tmpl.fields.indexOf(f);
      if (i >= 0) h.values[i] = v;
      else added.set(f, v);
    }
    if (!added.size) return 0;
    const max = this.cfg("hash-max-listpack-entries");
    if (h.enc === "template-listpack" && h.values.length + added.size > max) this.hashConvert(kv, `The hash has more than ${max} fields (the limit is hash-max-listpack-entries)`);
    this.toTemplate(kv, [...this.hashPairs(h), ...added], (kv.value as Extract<HashVal, { tmpl: HashTemplate }>).enc);
    return added.size;
  }

  /** hashTypeSet. A plain write clears the field's own expiry; HINCRBY keeps it. */
  hashSet(kv: KV, f: string, v: string, keepTtl = false): boolean {
    let h = kv.value as HashVal;
    const maxV = this.cfg("hash-max-listpack-value");
    const max = this.cfg("hash-max-listpack-entries");
    const tmpl = h.enc === "template-listpack";
    if ((tmpl || h.enc === "listpack" || h.enc === "listpackex") && ((!tmpl && f.length > maxV) || v.length > maxV)) {
      this.hashConvert(kv, `A ${tmpl ? "" : "field or a "}value is longer than ${maxV} bytes (the limit is hash-max-listpack-value)`);
      h = kv.value as HashVal;
    }
    if (h.enc === "template-listpack" || h.enc === "template-array") return this.hashSetAll(kv, [[f, v]]) > 0;
    const ttl = h.enc === "listpack" ? undefined : h.ttl;
    if (h.enc === "listpack" || h.enc === "listpackex") {
      const p = h.pairs.find((x) => x[0] === f);
      if (p) p[1] = v;
      else h.pairs.push([f, v]);
      if (p && ttl?.has(f) && !keepTtl) this.clearedByWrite(kv, f);
      if (h.pairs.length > max) this.hashConvert(kv, `The hash has more than ${max} fields (the limit is hash-max-listpack-entries)`);
      return !p;
    }
    if (ttl?.has(f) && !keepTtl) this.clearedByWrite(kv, f);
    return h.dict.set(f, v);
  }
  private clearedByWrite(kv: KV, f: string): void {
    this.setMemberExpiry(kv, f, null);
    this.note(`You wrote a new value to "${f}", and that removed its end time. SET does the same with a whole key.`);
  }

  /** Returns how many of the names were there, expired ones included. */
  hashRemove(h: HashVal, ...names: string[]): number {
    if (h.enc === "template-listpack" || h.enc === "template-array") {
      const keep = h.tmpl.fields.map((f) => !names.includes(f));
      const fields = h.tmpl.fields.filter((_, i) => keep[i]);
      const gone = keep.length - fields.length;
      h.values = h.values.filter((_, i) => keep[i]);
      if (gone && fields.length) {
        h.tmpl = this.templateFor(fields, h.tmpl);
        this.note(`This hash has other field names now, so it uses another shared list of names: template ${h.tmpl.id}.`);
      }
      return gone;
    }
    let n = 0;
    for (const f of names) {
      if (h.enc !== "listpack") h.ttl?.delete(f);
      if (h.enc === "hashtable") n += Number(h.dict.delete(f));
      else {
        const i = h.pairs.findIndex((p) => p[0] === f);
        if (i >= 0) h.pairs.splice(i, 1);
        n += Number(i >= 0);
      }
    }
    return n;
  }

  /** What readers see: expired fields are skipped. HLEN counts them all, so it uses hashSize. */
  hashPairs(h: HashVal): [string, string][] {
    if (h.enc === "listpack") return h.pairs;
    if (h.enc === "template-listpack" || h.enc === "template-array") return h.tmpl.fields.map((f, i) => [f, h.values[i]]);
    const all = h.enc === "listpackex" ? h.pairs : h.dict.entries().map((e) => [e.key, e.val] as [string, string]);
    return h.ttl?.size ? all.filter(([f]) => !this.memberExpired(h, f)) : all;
  }
  hashSize(h: HashVal): number {
    return h.enc === "hashtable" ? h.dict.size : h.enc === "listpack" || h.enc === "listpackex" ? h.pairs.length : h.values.length;
  }

  /** The shared name lists in use. Redis keeps a registry; here they are found through the keys that use them. */
  templates(): { tmpl: HashTemplate; keys: number }[] {
    const seen = new Map<HashTemplate, number>();
    for (const { value: v } of this.db.values())
      if (v.type === "hash" && (v.enc === "template-listpack" || v.enc === "template-array")) seen.set(v.tmpl, (seen.get(v.tmpl) ?? 0) + 1);
    return [...seen].map(([tmpl, keys]) => ({ tmpl, keys }));
  }
  /** hashTemplateGetOrCreate: an equal field set is reused, and a new one takes the lowest free number. */
  private templateFor(fields: string[], leaving?: HashTemplate): HashTemplate {
    const live = this.templates();
    const had = live.find((t) => sameFields(t.tmpl.fields, fields));
    if (had) return had.tmpl;
    // The template being left is still registered while its successor is created.
    const taken = new Set([...live.map((t) => t.tmpl.id), leaving?.id]);
    let id = 0;
    while (taken.has(id)) id++;
    return { id, fields };
  }
  private toTemplate(kv: KV, pairs: [string, string][], enc: "template-listpack" | "template-array"): void {
    const sorted = pairs.slice().sort((a, b) => compareFields(a[0], b[0]));
    const old = kv.value as HashVal;
    const fields = sorted.map((p) => p[0]);
    const known = this.templates().some((t) => sameFields(t.tmpl.fields, fields));
    const tmpl = this.templateFor(fields, "tmpl" in old ? old.tmpl : undefined);
    kv.value = { type: "hash", enc, tmpl, values: sorted.map((p) => p[1]) };
    this.note(known ? `Another key has the same field names. So this key uses the same shared list of names (template ${tmpl.id}) and stores only its values.` : `No other key had these field names. Redis saved them once in a shared list, template ${tmpl.id}, and this key stores only its values.`);
  }
  /** hashTypeTryConvertToTemplate, run after a write. Off unless hash-min-template-entries is set. */
  hashCompact(kv: KV): void {
    const h = kv.value as HashVal;
    const min = this.cfg("hash-min-template-entries");
    const max = this.cfg("hash-max-template-entries");
    if (!min || h.enc === "listpackex" || h.enc === "template-listpack" || h.enc === "template-array" || (h.enc === "hashtable" && h.ttl)) return;
    const n = this.hashSize(h);
    if (n >= min && (!max || n <= max)) this.toTemplate(kv, this.hashPairs(h), h.enc === "listpack" ? "template-listpack" : "template-array");
  }

  /* ---------------------------------------------------------------- sets */

  newDict<V>(hint = 0): Dict<V> {
    const d = new Dict<V>(hint);
    d.onEvent = (t) => this.note(t);
    return d;
  }

  setCreate(first: string, hint: number): SetVal {
    if (parseI64(first) !== null && hint <= this.cfg("set-max-intset-entries")) return { type: "set", enc: "intset", ints: [] };
    if (this.profile !== "7.0" && hint <= this.cfg("set-max-listpack-entries")) return { type: "set", enc: "listpack", items: [] };
    return { type: "set", enc: "hashtable", dict: this.newDict<null>(hint) };
  }

  setMembers(s: SetVal): string[] {
    if (s.enc === "intset") return s.ints.map(String);
    if (s.enc === "listpack") return s.items;
    const all = s.enc === "listpackex" ? s.items : s.dict.entries().map((e) => e.key);
    return s.ttl?.size ? all.filter((m) => !this.memberExpired(s, m)) : all;
  }

  setHas(s: SetVal, m: string): boolean {
    if (s.enc === "intset") {
      const v = parseI64(m);
      return v !== null && s.ints.includes(v);
    }
    if (this.memberExpired(s, m)) return false;
    if (s.enc === "hashtable") return s.dict.find(m) !== undefined;
    return s.items.includes(m);
  }

  /** Every member that takes space, expired or not. SCARD answers with this. */
  setSize(s: SetVal): number {
    return s.enc === "intset" ? s.ints.length : s.enc === "hashtable" ? s.dict.size : s.items.length;
  }

  private setToDict(s: SetVal, hint: number, why: string): SetVal {
    const dict = this.newDict<null>(hint);
    for (const m of this.setMembers(s)) dict.set(m, null);
    this.note(`${why}. So Redis changed the set to a hash table, which finds any member quickly.`);
    return { type: "set", enc: "hashtable", dict, ...(s.enc === "listpackex" ? { ttl: s.ttl } : {}) };
  }

  /** setTypeAdd. Returns the (possibly converted) set. */
  setAdd(s: SetVal, m: string): { set: SetVal; added: boolean } {
    if (s.enc === "intset") {
      const v = parseI64(m);
      if (v !== null) {
        let lo = 0;
        let hi = s.ints.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (s.ints[mid] < v) lo = mid + 1;
          else hi = mid;
        }
        if (s.ints[lo] === v) return { set: s, added: false };
        const before = s.width ?? 2;
        const width = Math.max(before, intsetWidth(v));
        s.ints.splice(lo, 0, v);
        s.width = width;
        if (s.ints.length > 1 && before !== width)
          this.note(`${m} needs ${width * 8} bits. In this form (an intset) all numbers have the same size, so Redis rewrote every number with ${width * 8} bits.`);
        const max = this.cfg("set-max-intset-entries");
        if (s.ints.length > max) return { set: this.setToDict(s, s.ints.length, `The set has more than ${max} numbers (the limit is set-max-intset-entries)`), added: true };
        return { set: s, added: true };
      }
      const longest = s.ints.reduce((n, x) => Math.max(n, String(x).length), 0);
      const small =
        this.profile !== "7.0" &&
        s.ints.length < this.cfg("set-max-listpack-entries") &&
        m.length <= this.cfg("set-max-listpack-value") &&
        longest <= this.cfg("set-max-listpack-value");
      if (small) {
        this.note("The new member isn't a whole number, so the set can't stay a sorted row of numbers (an intset). Redis changed it to a small block that can hold any text (a listpack).");
        return { set: { type: "set", enc: "listpack", items: [...s.ints.map(String), m] }, added: true };
      }
      const d = this.setToDict(s, s.ints.length + 1, "The new member isn't a whole number, and the set is too big for one block (a listpack)");
      return { set: d, added: (d as Extract<SetVal, { enc: "hashtable" }>).dict.set(m, null) };
    }
    if (s.enc === "listpack" || s.enc === "listpackex") {
      if (s.items.includes(m)) return { set: s, added: false };
      const maxN = this.cfg("set-max-listpack-entries");
      const maxV = this.cfg("set-max-listpack-value");
      if (s.items.length < maxN && m.length <= maxV) {
        s.items.push(m);
        return { set: s, added: true };
      }
      const d = this.setToDict(
        s,
        s.items.length + 1,
        m.length > maxV ? `The new member is longer than ${maxV} bytes (the limit is set-max-listpack-value)` : `The set has more than ${maxN} members (the limit is set-max-listpack-entries)`,
      );
      (d as Extract<SetVal, { enc: "hashtable" }>).dict.set(m, null);
      return { set: d, added: true };
    }
    return { set: s, added: s.dict.set(m, null) };
  }

  setRemove(s: SetVal, m: string): boolean {
    if (s.enc === "intset") {
      const v = parseI64(m);
      const i = v === null ? -1 : s.ints.indexOf(v);
      if (i >= 0) s.ints.splice(i, 1);
      return i >= 0;
    }
    if (s.enc !== "listpack") s.ttl?.delete(m);
    if (s.enc === "hashtable") return s.dict.delete(m);
    const i = s.items.indexOf(m);
    if (i >= 0) s.items.splice(i, 1);
    return i >= 0;
  }

  /* --------------------------------------------------------- sorted sets */

  private newTree(reserve: number): ZTree {
    const t = new ZTree({ reserve });
    t.onEvent = (x) => this.note(x);
    return t;
  }

  zsetCreate(hint: number, eleLen: number): ZsetVal {
    if (hint <= this.cfg("zset-max-listpack-entries") && eleLen <= this.cfg("zset-max-listpack-value"))
      return { type: "zset", enc: "listpack", items: [] };
    if (!this.skiplist) return { type: "zset", enc: "btree", tree: this.newTree(0) };
    return { type: "zset", enc: "skiplist", zsl: new SkipList(Math.floor(this.rng() * 1e9)), dict: this.newDict<SkipNode>(hint) };
  }

  /** zsetConvertAndExpand */
  zsetConvert(kv: KV, why: string): void {
    const z = kv.value as ZsetVal;
    if (z.enc !== "listpack") return;
    if (!this.skiplist) {
      const tree = this.newTree(z.items.length + 1);
      for (const it of z.items) tree.insert(it.score, it.ele);
      kv.value = { type: "zset", enc: "btree", tree };
      this.note(`${why}. So Redis moved it from one block (a listpack) to a B+ tree, which keeps the members in order in many small blocks. An index finds a member by its name.`);
      return;
    }
    const zsl = new SkipList(Math.floor(this.rng() * 1e9));
    const dict = this.newDict<SkipNode>(z.items.length + 1);
    for (const it of z.items) dict.set(it.ele, zsl.insert(it.score, it.ele));
    kv.value = { type: "zset", enc: "skiplist", zsl, dict };
    this.note(`${why}. So Redis moved it from one block (a listpack) to a skip list, which keeps the members in order. A hash table finds a member by its name.`);
  }

  zsetScore(z: ZsetVal, ele: string): number | undefined {
    if (z.enc === "listpack") return z.items.find((i) => i.ele === ele)?.score;
    return z.enc === "btree" ? z.tree.score(ele) : z.dict.find(ele)?.val.score;
  }

  zsetItems(z: ZsetVal): { ele: string; score: number }[] {
    return z.enc === "listpack" ? z.items : z.enc === "btree" ? z.tree.toArray() : z.zsl.toArray();
  }
  zsetSize(z: ZsetVal): number {
    return z.enc === "listpack" ? z.items.length : z.enc === "btree" ? z.tree.length : z.zsl.length;
  }

  zsetAdd(kv: KV, ele: string, score: number): "added" | "updated" | "same" {
    let z = kv.value as ZsetVal;
    const cur = this.zsetScore(z, ele);
    if (cur === score) return "same";
    if (z.enc === "listpack") {
      const maxN = this.cfg("zset-max-listpack-entries");
      const maxV = this.cfg("zset-max-listpack-value");
      if (cur === undefined && (z.items.length + 1 > maxN || ele.length > maxV)) {
        this.zsetConvert(kv, ele.length > maxV ? `The new member is longer than ${maxV} bytes (the limit is zset-max-listpack-value)` : `The sorted set has more than ${maxN} members (the limit is zset-max-listpack-entries)`);
        z = kv.value as ZsetVal;
      } else {
        z.items = z.items.filter((i) => i.ele !== ele);
        const at = z.items.findIndex((i) => i.score > score || (i.score === score && i.ele > ele));
        z.items.splice(at === -1 ? z.items.length : at, 0, { ele, score });
        return cur === undefined ? "added" : "updated";
      }
    }
    if (z.enc === "btree") {
      if (cur === undefined) {
        const leaf = z.tree.insert(score, ele);
        this.note(`Redis put the member into block (leaf) ${leaf.id} of the tree, which now holds ${leaf.items.length} of at most 96 members. The index remembers which block the name is in.`);
        return "added";
      }
      const how = z.tree.update(ele, score);
      this.note(
        how === "in-place"
          ? "The member stays between the same neighbours, so Redis only had to change the number."
          : how === "same-leaf"
            ? "The member moved to another place in the same block (leaf). The index of names didn't have to change."
            : "The member moved to another block (leaf), and the index of names now points there.",
      );
      return "updated";
    }
    if (z.enc !== "skiplist") return "same";
    const e = z.dict.find(ele);
    if (e) {
      const how = z.zsl.updateScore(e.val, score);
      this.note(
        how === "in-place"
          ? "The member stays between the same neighbours, so Redis only had to change the number."
          : "The member moved to a new place in the skip list. Its entry in the hash table didn't have to change.",
      );
      return "updated";
    }
    const node = z.zsl.insert(score, ele);
    z.dict.set(ele, node);
    this.note(`Redis added the member to the skip list with ${node.level.length} level${node.level.length > 1 ? "s" : ""}, and to the hash table.`);
    return "added";
  }

  zsetRemove(z: ZsetVal, ele: string): boolean {
    if (z.enc === "listpack") {
      const n = z.items.length;
      z.items = z.items.filter((i) => i.ele !== ele);
      return z.items.length < n;
    }
    if (z.enc === "btree") return z.tree.delete(ele);
    const e = z.dict.find(ele);
    if (!e) return false;
    z.zsl.delete(e.val.score, ele);
    return z.dict.delete(ele);
  }

  /* -------------------------------------------------------------- memory */

  /** Estimated allocations behind one key. The dict slot that points at it is counted separately. */
  memoryParts(kv: KV): MemoryPart[] {
    const parts: MemoryPart[] = [];
    const add = (label: string, requested: number) => parts.push({ label, requested, allocated: sizeClass(requested) });
    const base = kvobjBase(kv.key.length, kv.expireAt !== null);
    const v = kv.value;
    const sds = (s: string) => sdsNew(s.length).bytes;
    if (v.type === "string") {
      add(v.enc === "embstr" ? "Object + key + value" : "Object + key", v.enc === "embstr" ? base + v.s.length + 4 : base);
      if (v.sds) parts.push({ label: "Value (SDS)", requested: v.sds.len + (v.sds.bytes - v.sds.alloc), allocated: v.sds.bytes });
      return parts;
    }
    add("Object + key", base);
    if (v.type === "stream") return [...parts, ...streamParts(v)];
    if (v.enc === "listpackex") {
      const time = (n: string) => String(v.ttl.get(n) ?? 0);
      add("Expiry wrapper", LISTPACK_EX);
      add("Listpack", lpBytes(v.type === "hash" ? v.pairs.flatMap(([f, x]) => [f, x, time(f)]) : v.items.flatMap((m) => [m, time(m)])));
    } else if (v.enc === "template-listpack" || v.enc === "template-array") {
      if (v.enc === "template-listpack") add("Listpack of values", lpBytes([String(v.tmpl.id), ...v.values]));
      else {
        add("Array of values", 24 + 8 * v.values.length);
        for (const x of v.values) parts.push({ label: "Value (SDS)", requested: x.length + 4, allocated: sds(x) });
      }
      const share = Math.floor(templateBytes(v.tmpl) / Math.max(1, this.templates().find((t) => t.tmpl === v.tmpl)?.keys ?? 1));
      parts.push({ label: "Share of the template", requested: share, allocated: share });
    } else if (v.enc === "btree") {
      for (const p of v.tree.memory()) parts.push({ label: p.n > 1 ? `${p.label} × ${p.n}` : p.label, requested: p.requested, allocated: p.allocated });
    } else if (v.enc === "listpack") {
      const flat =
        v.type === "list" || v.type === "set"
          ? v.items
          : v.type === "hash"
            ? v.pairs.flat()
            : v.items.flatMap((i) => [i.ele, String(i.score)]);
      add("Listpack", lpBytes(flat));
    } else if (v.enc === "quicklist") {
      add("Quicklist header", QUICKLIST_STRUCT);
      for (const n of v.nodes) {
        add("Quicklist node", QUICKLIST_NODE);
        add("Listpack", lpBytes(n));
      }
    } else if (v.enc === "intset") add("Intset", 8 + (v.width ?? 2) * v.ints.length);
    else {
      const d: Dict<unknown> = v.dict;
      const ttl = v.type === "zset" ? undefined : v.ttl;
      add("Dict header", DICT_STRUCT + (ttl ? DICT_EXPIRE_META : 0));
      if (ttl?.size) parts.push({ label: `Expiry data × ${ttl.size}`, requested: EXPIRE_META * ttl.size, allocated: EXPIRE_META * ttl.size });
      if (d.ht[0].length) add("Bucket array", d.ht[0].length * 8);
      if (d.ht[1].length) add("Bucket array (new)", d.ht[1].length * 8);
      // no_value dicts store a lone key straight in the bucket; only chained ones need an entry.
      for (const t of d.ht) for (const b of t) for (let i = 1; i < b.length; i++) add("Chain entry", DICT_ENTRY_NO_VALUE);
      if (v.type === "set") for (const e of d.entries()) parts.push({ label: "Member (SDS)", requested: e.key.length + 2, allocated: sds(e.key) });
      if (v.type === "hash")
        for (const e of v.dict.entries()) {
          const f = e.key.length + (e.key.length < 32 ? 2 : 4);
          const whole = f + e.val.length + 4;
          if (whole <= 128) add("Field + value", whole);
          else {
            add("Field", f + 8);
            parts.push({ label: "Value (SDS)", requested: e.val.length + 4, allocated: sds(e.val) });
          }
        }
      if (v.type === "zset") {
        add("Skip list header", 40);
        add("Skip list head node", 16 + 32 * 16);
        for (const n of v.zsl.toArray()) add("Skip list node", 16 + 16 * n.level.length + n.ele.length + (n.ele.length < 32 ? 2 : 4));
      }
    }
    return parts;
  }

  keyMemory(kv: KV): number {
    return this.memoryParts(kv).reduce((n, p) => n + p.allocated, 0);
  }

  /** Dataset only: keys, values and the two keyspace tables. Not a process size. */
  usedMemory(): number {
    let n = 0;
    let vol = 0;
    for (const kv of this.db.values()) {
      n += this.keyMemory(kv);
      if (kv.expireAt !== null) vol++;
    }
    const table = (k: number) => (k === 0 ? 0 : Math.max(4, 2 ** Math.ceil(Math.log2(k))) * 8);
    return n + table(this.db.size) + table(vol);
  }

  encodingOf(kv: KV): string {
    return kv.value.enc;
  }
}

/** The expiry times inside a hash or a set, if it has room for them. */
export function subTtls(v: Value): Ttls | undefined {
  return (v.type === "hash" || v.type === "set") && "ttl" in v ? v.ttl : undefined;
}

export { lpEntry };
