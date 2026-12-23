import { COMMANDS } from "../commands";
import type { KV, MiniRedis } from "../redis";
import { arr, bulk, err, int, NIL, OK, type Reply } from "../reply";
import { parseI64, splitArgs } from "../util";
import { crc16, hashedPart } from "@/sims/cluster";
import { installLibraries, library, native, Rand48 } from "./lib";
import { CompileError, parse } from "./parse";
import { Interp } from "./run";
import { sha1hex } from "./sha1";
import { fmtG, LuaError, LuaTable, StepLimit, toI64, toNum, toStr, typeOf, type LuaFn, type LuaValue } from "./values";

/**
 * EVAL, SCRIPT, FUNCTION and FCALL on top of MiniRedis, after eval.c, functions.c, script.c and
 * script_lua.c. Commands run through MiniRedis.call, so a script can do what the simulator can.
 */
export interface ScriptCall {
  argv: string[];
  reply: Reply;
  slot: number | null;
}
export interface ScriptResult {
  reply: Reply;
  /** Set when a script ran, with every redis.call it made. */
  calls: ScriptCall[];
  /** What the AOF and the replicas get. */
  effects: string[][];
  steps: number;
  /** Reached the step limit. The script "is still running" and hasn't replied. */
  busy: { wrote: boolean; name: string; eval: boolean } | null;
  sha: string | null;
}
export interface ClusterView {
  me: string;
  owner: (slot: number) => string;
}
type Flags = Set<string>;
interface Func {
  name: string;
  lib: string;
  fn: LuaFn;
  vm: Interp;
  flags: Flags;
  description: string | null;
}
interface Run {
  name: string;
  /** No shebang: the old behaviour, without declared flags. */
  compat: boolean;
  readOnly: boolean;
  crossSlot: boolean;
  slot: number;
  wrote: boolean;
  repl: number;
  calls: ScriptCall[];
  effects: string[][];
}

const FLAGS = ["no-writes", "allow-oom", "allow-stale", "no-cluster", "allow-cross-slot-keys"];
const NOT_IN_SCRIPTS = new Set("multi exec discard watch unwatch eval evalsha eval_ro evalsha_ro fcall fcall_ro script function subscribe unsubscribe psubscribe punsubscribe ssubscribe sunsubscribe auth hello config client save bgsave shutdown monitor sync psync".split(" "));
export const slotOf = (k: string) => crc16(hashedPart(k)) & 16383;
const oneLine = (s: string) => s.replace(/[\r\n]/g, " ");

/** Which arguments are keys, for the commands the simulator has. */
export function keysOf(argv: string[]): string[] {
  const c = argv[0].toLowerCase();
  const spec = COMMANDS[c];
  if (!spec || !/ (key|source)\b/.test(spec.usage) || argv.length < 2) return [];
  if (c === "object" || c === "memory") return argv.slice(2, 3);
  if (["mset", "msetnx", "msetex"].includes(c)) return argv.slice(1).filter((_, i) => i % 2 === 0);
  if (/numkeys/.test(spec.usage)) return argv.slice(2, 2 + (Number(argv[1]) || 0));
  if (/\[key/.test(spec.usage)) return argv.slice(1);
  if (["rename", "renamenx", "lmove", "smove", "rpoplpush"].includes(c)) return argv.slice(1, 3);
  return argv.slice(1, 2);
}

/** How a number becomes a command argument: whole numbers in full, the rest in the shortest form that reads back the same. */
export function argNumber(n: number, legacy = false): string {
  if (Number.isInteger(n) && Math.abs(n) < 2 ** 53) return String(BigInt(n));
  if (legacy) return fmtG(n, 17);
  if (!Number.isFinite(n)) return Number.isNaN(n) ? "nan" : n > 0 ? "inf" : "-inf";
  // emit_digits() in fpconv_dtoa.c
  const sign = n < 0 ? "-" : "";
  const [m, e] = Math.abs(n).toExponential().split("e");
  const digits = m.replace(".", "");
  const k = Number(e) - (digits.length - 1);
  const exp = Math.abs(Number(e));
  if (k >= 0 && exp < digits.length + 7) return sign + digits + "0".repeat(k);
  if (k < 0 && (k > -7 || exp < 4)) {
    const at = digits.length + k;
    return at <= 0 ? `${sign}0.${"0".repeat(-at)}${digits}` : `${sign}${digits.slice(0, at)}.${digits.slice(at)}`;
  }
  return `${sign}${digits[0]}${digits.length > 1 ? `.${digits.slice(1)}` : ""}e${Number(e) < 0 ? "-" : "+"}${exp}`;
}

/** redisProtocolToLuaType with RESP2, the default inside a script. */
export function replyToLua(r: Reply): LuaValue {
  switch (r.t) {
    case "status": {
      const t = new LuaTable();
      t.set("ok", r.v);
      return t;
    }
    case "error":
      return errorTable(r.v);
    case "int":
      return Number(r.v);
    case "nil":
    case "nilarray":
      return false;
    case "array":
    case "set":
      return LuaTable.of(r.v.map(replyToLua));
    case "map":
      return LuaTable.of(r.v.flat().map(replyToLua));
    default:
      return r.v;
  }
}
/** luaPushErrorBuff: "-CODE text" keeps its code, anything else gets ERR. */
function errorTable(msg: string): LuaTable {
  const t = new LuaTable();
  const at = msg.indexOf(" ");
  t.set("err", at === -1 ? `ERR ${msg}` : msg);
  return t;
}
/** luaReplyToRedisReply with RESP2. */
export function luaToReply(v: LuaValue): Reply {
  if (typeof v === "string") return bulk(v);
  if (typeof v === "number") return int(toI64(v));
  if (v === true) return int(1);
  if (!(v instanceof LuaTable)) return NIL;
  const field = (k: string) => v.hash.get(k);
  const e = field("err");
  if (typeof e === "string") return err(oneLine(e));
  const ok = field("ok");
  if (typeof ok === "string") return { t: "status", v: oneLine(ok) };
  const d = field("double");
  if (typeof d === "number") return { t: "double", v: argNumber(d) };
  const out: Reply[] = [];
  for (let i = 1; ; i++) {
    const x = i <= v.arr.length ? v.arr[i - 1] : v.hash.get(i);
    if (x === undefined) return arr(out);
    out.push(luaToReply(x));
  }
}

export class ScriptEngine {
  /** The EVAL cache. Memory only: not in the RDB, the AOF or the stream to replicas. */
  scripts = new Map<string, { body: string; flags: Flags | null; loaded: boolean }>();
  /** Libraries. These are data: saved, logged and replicated. */
  libraries = new Map<string, { code: string; functions: Map<string, Func> }>();
  cluster: ClusterView | null = null;
  readOnlyReplica = false;
  maxSteps: number;
  private redis: MiniRedis;
  private rand = new Rand48();

  constructor(redis: MiniRedis, maxSteps = 200_000) {
    this.redis = redis;
    this.maxSteps = maxSteps;
  }

  configure(o: { cluster?: ClusterView | null; replica?: boolean }): void {
    if (o.cluster !== undefined) this.cluster = o.cluster;
    if (o.replica !== undefined) this.readOnlyReplica = o.replica;
  }
  /** A restart from saved data. Libraries are part of the data, the script cache isn't. */
  restart(): void {
    this.scripts.clear();
    this.rand = new Rand48();
    const libs = [...this.libraries.values()].map((l) => l.code);
    this.libraries.clear();
    for (const code of libs) this.load(code, false);
  }
  keyspace(): KV[] {
    return [...this.redis.db.values()];
  }

  /** Runs one command: the scripting family here, everything else in MiniRedis. */
  call(argv: string[]): ScriptResult {
    const name = (argv[0] ?? "").toLowerCase();
    const plain = (reply: Reply, sha: string | null = null): ScriptResult => ({ reply, calls: [], effects: [], steps: 0, busy: null, sha });
    const few = (n: number) => argv.length < n && plain(err(`ERR wrong number of arguments for '${name}' command`));
    if (["eval", "evalsha", "eval_ro", "evalsha_ro"].includes(name)) return few(3) || this.eval(argv, name.startsWith("evalsha"), name.endsWith("_ro"));
    if (name === "fcall" || name === "fcall_ro") return few(3) || this.fcall(argv, name === "fcall_ro");
    if (name === "script") return few(2) || plain(...this.script(argv));
    if (name === "function") return few(2) || plain(this.function(argv));
    const refused = this.refuse(keysOf(argv), !!COMMANDS[name]?.write);
    return plain(refused ?? this.redis.call(argv).reply);
  }

  private keys(argv: string[], bad: string): { keys: string[]; args: string[] } | Reply {
    const n = parseI64(argv[2]);
    if (n === null) return err(bad);
    if (n > BigInt(argv.length - 3)) return err("ERR Number of keys can't be greater than number of args");
    if (n < 0n) return err("ERR Number of keys can't be negative");
    return { keys: argv.slice(3, 3 + Number(n)), args: argv.slice(3 + Number(n)) };
  }

  /**
   * What processCommand decides before anything runs: getNodeByQuery on the declared keys, then the
   * replica check. A script counts as a write command only if it declares flags and not no-writes.
   */
  private refuse(keys: string[], writes: boolean): Reply | null {
    if (this.cluster && keys.length) {
      const slots = keys.map(slotOf);
      if (slots.some((s) => s !== slots[0])) return err("CROSSSLOT Keys in request don't hash to the same slot");
      const owner = this.cluster.owner(slots[0]);
      if (owner !== this.cluster.me || (this.readOnlyReplica && writes)) return err(`MOVED ${slots[0]} ${owner}`);
    }
    return this.readOnlyReplica && writes ? err("READONLY You can't write against a read only replica.") : null;
  }
  private declaresWrites = (flags: Flags | null) => flags !== null && !flags.has("no-writes");

  /* ---------------------------------------------------------------- EVAL */

  private eval(argv: string[], bySha: boolean, ro: boolean): ScriptResult {
    const no = (reply: Reply, sha: string | null = null): ScriptResult => ({ reply, calls: [], effects: [], steps: 0, busy: null, sha });
    const k = this.keys(argv, "ERR value is not an integer or out of range");
    if ("t" in k) return no(k);
    const sha = bySha ? argv[1].toLowerCase() : sha1hex(argv[1]);
    const head = this.scripts.get(sha)?.flags ?? (bySha ? null : shebang(argv[1]));
    const refused = this.refuse(k.keys, head instanceof Set && this.declaresWrites(head));
    if (refused) return no(refused);
    if (!this.scripts.has(sha)) {
      if (bySha) return no(err("NOSCRIPT No matching script. Please use EVAL."), sha);
      const e = this.define(argv[1], sha, false);
      if (e) return no(e, sha);
    }
    const s = this.scripts.get(sha) as { body: string; flags: Flags | null };
    const vm = new Interp(this.maxSteps, "user_script");
    installLibraries(vm, this.rand);
    return { ...this.run(vm, sha, s.flags, k.keys, ro, (run) => {
      vm.globals.set("redis", this.api(vm, run));
      vm.globals.set("KEYS", LuaTable.of([...k.keys]));
      vm.globals.set("ARGV", LuaTable.of([...k.args]));
      vm.globals.readonly = true;
      return vm.run(stripShebang(s.body));
    }), sha };
  }

  /** luaCreateFunction: compiles and caches. Returns an error reply or null. */
  private define(body: string, sha: string, loaded: boolean): Reply | null {
    const flags = shebang(body);
    if (typeof flags === "string") return err(flags);
    try {
      parse(stripShebang(body), "user_script");
    } catch (e) {
      if (e instanceof CompileError) return err(`ERR Error compiling script (new function): ${oneLine(e.message)}`);
      throw e;
    }
    this.scripts.set(sha, { body, flags, loaded });
    return null;
  }

  private script(argv: string[]): [Reply, (string | null)?] {
    const sub = argv[1].toLowerCase();
    if (sub === "load" && argv.length === 3) {
      const sha = sha1hex(argv[2]);
      const e = this.scripts.has(sha) ? null : this.define(argv[2], sha, true);
      return e ? [e] : [bulk(sha), sha];
    }
    if (sub === "exists" && argv.length > 2) return [arr(argv.slice(2).map((s) => int(this.scripts.has(s.toLowerCase()))))];
    if (sub === "flush") {
      if (argv.length > 3 || (argv[2] && !/^a?sync$/i.test(argv[2]))) return [err("ERR SCRIPT FLUSH only support SYNC|ASYNC option")];
      this.scripts.clear();
      return [OK];
    }
    if (sub === "kill") return [err("NOTBUSY No scripts in execution right now.")];
    return [err(`ERR unknown subcommand or wrong number of arguments for '${argv[1]}'. Try SCRIPT HELP.`)];
  }

  /* ----------------------------------------------------------- functions */

  private find(name: string): Func | undefined {
    for (const l of this.libraries.values()) if (l.functions.has(name)) return l.functions.get(name);
    return undefined;
  }

  private fcall(argv: string[], ro: boolean): ScriptResult {
    const no = (reply: Reply): ScriptResult => ({ reply, calls: [], effects: [], steps: 0, busy: null, sha: null });
    const f = this.find(argv[1]);
    if (!f) return no(err("ERR Function not found"));
    const k = this.keys(argv, "ERR Bad number of keys provided");
    if ("t" in k) return no(k);
    const refused = this.refuse(k.keys, this.declaresWrites(f.flags));
    if (refused) return no(refused);
    f.vm.steps = 0;
    return this.run(f.vm, f.name, f.flags, k.keys, ro, (run) => {
      f.vm.globals.readonly = false;
      f.vm.globals.set("redis", this.api(f.vm, run));
      f.vm.globals.readonly = true;
      return f.fn.fn([LuaTable.of([...k.keys]), LuaTable.of([...k.args])]);
    });
  }

  private function(argv: string[]): Reply {
    const sub = argv[1].toLowerCase();
    if (sub === "load") {
      const opts = argv.slice(2, -1);
      const odd = opts.find((o) => o.toLowerCase() !== "replace");
      if (odd) return err(`ERR Unknown option given: ${odd}`);
      if (argv.length < 3) return err("ERR Function code is missing");
      return this.load(argv[argv.length - 1], opts.length > 0);
    }
    if (sub === "delete" && argv.length === 3) return this.libraries.delete(argv[2]) ? OK : err("ERR Library not found");
    if (sub === "flush") {
      this.libraries.clear();
      return OK;
    }
    if (sub === "list")
      return arr(
        [...this.libraries].map(([name, l]) => ({
          t: "map",
          v: [
            [bulk("library_name"), bulk(name)],
            [bulk("engine"), bulk("LUA")],
            [bulk("functions"), arr([...l.functions.values()].map((f) => ({ t: "map", v: [[bulk("name"), bulk(f.name)], [bulk("description"), f.description === null ? NIL : bulk(f.description)], [bulk("flags"), { t: "set", v: [...f.flags].map((x) => ({ t: "status", v: x })) }]] })))],
            ...(argv[2]?.toLowerCase() === "withcode" ? [[bulk("library_code"), bulk(l.code)] as [Reply, Reply]] : []),
          ],
        })),
      );
    if (sub === "kill") return err("NOTBUSY No scripts in execution right now.");
    return err(`ERR unknown subcommand or wrong number of arguments for '${argv[1]}'. Try FUNCTION HELP.`);
  }

  /** functionsCreateWithLibraryCtx */
  private load(code: string, replace: boolean): Reply {
    if (!code.startsWith("#!")) return err("ERR Missing library metadata");
    const nl = code.indexOf("\n");
    const parts = nl === -1 ? null : splitArgs(code.slice(0, nl));
    if (!parts?.length) return err("ERR Invalid library metadata");
    let lib: string | null = null;
    for (const p of parts.slice(1)) {
      if (!/^name=/i.test(p)) return err(`ERR Invalid metadata value given: ${p}`);
      if (lib !== null) return err("ERR Invalid metadata value, name argument was given multiple times");
      lib = p.slice(5);
    }
    if (lib === null) return err("ERR Library name was not given");
    const badName = "ERR Library names can only contain letters, numbers, or underscores(_) and must be at least one character long";
    if (!/^\w+$/.test(lib)) return err(badName);
    if (parts[0].slice(2).toLowerCase() !== "lua") return err(`ERR Engine '${parts[0].slice(2)}' not found`);
    if (this.libraries.has(lib) && !replace) return err(`ERR Library '${lib}' already exists`);

    const vm = new Interp(this.maxSteps, "user_function");
    const functions = new Map<string, Func>();
    const register = native((a) => {
      const stop = (m: string): never => {
        throw vm.raise(new LuaError(errorTable(`ERR ${m}`)));
      };
      if (a.length < 1 || a.length > 2) stop("wrong number of arguments to redis.register_function");
      let [name, fn] = a;
      let flags: string[] = [];
      let description: string | null = null;
      if (a.length === 1) {
        if (!(a[0] instanceof LuaTable)) return stop("calling redis.register_function with a single argument is only applicable to Lua table (representing named arguments).");
        name = undefined;
        for (const k of a[0].keys()) {
          const v = a[0].get(k);
          const key = String(k).toLowerCase();
          if (key === "function_name") name = toStr(v) ?? stop("function_name argument given to redis.register_function must be a string");
          else if (key === "description") description = toStr(v) ?? stop("description argument given to redis.register_function must be a string");
          else if (key === "callback") fn = typeOf(v) === "function" ? v : stop("callback argument given to redis.register_function must be a function");
          else if (key === "flags") {
            if (!(v instanceof LuaTable)) return stop("flags argument to redis.register_function must be a table representing function flags");
            flags = v.arr.map((x) => String(x).toLowerCase());
            if (flags.some((x) => !FLAGS.includes(x))) stop("unknown flag given");
          } else stop("unknown argument given to redis.register_function");
        }
        if (name === undefined) stop("redis.register_function must get a function name argument");
        if (fn === undefined) stop("redis.register_function must get a callback argument");
      } else {
        name = toStr(name) ?? stop("first argument to redis.register_function must be a string");
        if (typeOf(fn) !== "function") stop("second argument to redis.register_function must be a function");
      }
      const n = name as string;
      if (!/^\w+$/.test(n)) stop(badName.slice(4));
      if (functions.has(n)) stop("Function already exists in the library");
      functions.set(n, { name: n, lib: lib as string, fn: fn as LuaFn, vm, flags: new Set(flags), description });
      return [];
    });
    // While a library loads, `redis` can register and log, and nothing else exists.
    const refuse = (k: LuaValue): never => vm.error(`Script attempted to access nonexistent global variable '${String(k)}'`);
    const api = library({ register_function: register, ...this.logging() });
    api.missing = refuse;
    vm.globals.set("redis", api);
    vm.globals.missing = refuse;
    vm.globals.readonly = true;
    try {
      vm.run(code.slice(nl));
    } catch (e) {
      if (e instanceof CompileError) return err(`ERR Error compiling function: ${oneLine(e.message)}`);
      if (e instanceof StepLimit) return err("ERR Error registering functions: ERR FUNCTION LOAD timeout");
      if (e instanceof LuaError) return err(`ERR Error registering functions: ${oneLine(errorText(e.value))}`);
      throw e;
    }
    if (!functions.size) return err("ERR No functions registered");
    for (const n of functions.keys()) {
      const old = this.find(n);
      if (old && old.lib !== lib) return err(`ERR Function ${n} already exists`);
    }
    // From now on its functions see the normal globals. Locals of the library live on between calls.
    vm.globals.readonly = false;
    vm.globals.missing = null;
    installLibraries(vm, this.rand);
    this.libraries.set(lib, { code, functions });
    return bulk(lib);
  }

  /* ------------------------------------------------------- running a script */

  private run(vm: Interp, name: string, flags: Flags | null, keys: string[], ro: boolean, start: (run: Run) => LuaValue[]): ScriptResult {
    const run: Run = {
      name,
      compat: flags === null,
      readOnly: ro || !!flags?.has("no-writes"),
      crossSlot: flags === null || flags.has("allow-cross-slot-keys"),
      slot: keys.length ? slotOf(keys[0]) : -1,
      wrote: false,
      repl: 3,
      calls: [],
      effects: [],
    };
    const done = (reply: Reply, busy: ScriptResult["busy"] = null): ScriptResult => ({ reply, calls: run.calls, effects: run.effects.length > 1 ? [["MULTI"], ...run.effects, ["EXEC"]] : run.effects, steps: vm.steps, busy, sha: null });
    // scriptPrepareForRun: with declared flags the answer comes before the script starts.
    if (flags) {
      if (flags.has("no-cluster") && this.cluster) return done(err("ERR Can not run script on cluster, 'no-cluster' flag is set."));
      if (ro && !flags.has("no-writes")) return done(err("ERR Can not execute a script with write flag using *_ro command."));
    }
    // Time stands still while a script runs.
    const { now } = this.redis;
    const t = now();
    this.redis.now = () => t;
    vm.lines = [0];
    try {
      return done(luaToReply(start(run)[0]));
    } catch (e) {
      if (e instanceof StepLimit) return done(NIL, { wrote: run.wrote, name, eval: vm.chunk === "user_script" });
      if (!(e instanceof LuaError)) throw e;
      return done(err(`${oneLine(errorText(e.value))} script: ${name}, on @${vm.chunk}:${e.line}.`));
    } finally {
      this.redis.now = now;
    }
  }

  private logging() {
    return { log: () => [], LOG_DEBUG: 0, LOG_VERBOSE: 1, LOG_NOTICE: 2, LOG_WARNING: 3, REDIS_VERSION: this.redis.profile === "7.0" ? "7.0.15" : "8.12.2", REDIS_VERSION_NUM: this.redis.profile === "7.0" ? 0x070f : 0x080c02 };
  }

  private api(vm: Interp, run: Run): LuaTable {
    const stop = (m: string): never => {
      throw vm.raise(new LuaError(errorTable(`ERR ${m}`)));
    };
    const single = (key: "ok" | "err") => (a: LuaValue[]) => {
      if (a.length !== 1 || typeof a[0] !== "string") return [errorTable("ERR wrong number or type of arguments")];
      if (key === "err") return [errorTable(a[0].replace(/^-/, "").replace(/[\r\n]+$/, ""))];
      const t = new LuaTable();
      t.set("ok", a[0]);
      return [t];
    };
    const command = (raise: boolean) => (a: LuaValue[]) => {
      const r = this.scriptCall(run, a);
      const v = typeof r === "string" ? errorTable(`ERR ${r}`) : replyToLua(r);
      if (raise && v instanceof LuaTable && (typeof r === "string" || r.t === "error")) throw vm.raise(new LuaError(v));
      return [v];
    };
    return library({
      call: command(true),
      pcall: command(false),
      error_reply: single("err"),
      status_reply: single("ok"),
      sha1hex: (a) => [a.length === 1 ? sha1hex(toStr(a[0]) ?? "") : stop("wrong number of arguments")],
      ...this.logging(),
      replicate_commands: () => [true],
      breakpoint: () => [false],
      debug: () => [],
      setresp: (a) => (toNum(a[0]) === 2 ? [] : stop("LAB only RESP2 is available to scripts here")),
      set_repl: (a) => {
        if (a.length !== 1) stop("redis.set_repl() requires one argument.");
        run.repl = toNum(a[0]) ?? 0;
        return [];
      },
      REPL_NONE: 0,
      REPL_AOF: 1,
      REPL_SLAVE: 2,
      REPL_REPLICA: 2,
      REPL_ALL: 3,
    });
  }

  /** scriptCall in script.c. Returns the reply, or the text of an error found before the command ran. */
  private scriptCall(run: Run, a: LuaValue[]): Reply | string {
    if (!a.length) return "Please specify at least one argument for this redis lib call";
    const argv: string[] = [];
    for (const v of a) {
      if (typeof v === "number") argv.push(argNumber(v, this.redis.profile === "7.0"));
      else if (typeof v === "string") argv.push(v);
      else return "Lua redis lib command arguments must be strings or integers";
    }
    const keys = keysOf(argv);
    const log = (reply: Reply | string): Reply | string => {
      run.calls.push({ argv, reply: typeof reply === "string" ? err(`ERR ${reply}`) : reply, slot: keys.length ? slotOf(keys[0]) : null });
      return reply;
    };
    const name = argv[0].toLowerCase();
    if (NOT_IN_SCRIPTS.has(name)) return log("This Redis command is not allowed from script");
    const spec = COMMANDS[name];
    if (!spec) {
      const r = this.redis.call(argv).reply;
      return log(r.t === "error" && r.v.startsWith("LAB") ? r : "Unknown Redis command called from script");
    }
    if ((spec.arity > 0 && spec.arity !== argv.length) || argv.length < -spec.arity) return log("Wrong number of args calling Redis command from script");
    if (spec.write) {
      if (run.readOnly) return log("Write commands are not allowed from read-only scripts.");
      if (!run.wrote && this.readOnlyReplica) return log(err("READONLY You can't write against a read only replica."));
      run.wrote = true;
    }
    if (this.cluster && keys.length) {
      const slots = keys.map(slotOf);
      if (slots.some((s) => s !== slots[0])) return log(`Command '${name}' in script attempted to access keys that don't hash to the same slot`);
      if (this.cluster.owner(slots[0]) !== this.cluster.me) return log("Script attempted to access a non local key in a cluster node");
      if (!run.crossSlot) {
        if (run.slot === -1) run.slot = slots[0];
        else if (run.slot !== slots[0]) return log("Script attempted to access keys that do not hash to the same slot");
      }
    }
    const before = this.redis.dirty;
    const { reply } = this.redis.call(argv);
    if (spec.write && this.redis.dirty !== before && run.repl) run.effects.push(this.propagated(name, argv, reply));
    return log(reply);
  }

  /** Commands that would give another result elsewhere are sent as what they did. */
  private propagated(name: string, argv: string[], reply: Reply): string[] {
    const key = argv[1];
    const kv = this.redis.db.get(key);
    if (/^p?expire(at)?$/.test(name)) return kv?.expireAt ? ["PEXPIREAT", key, String(kv.expireAt)] : ["DEL", key];
    if (name === "set" && kv?.expireAt && argv.slice(3).some((o) => /^(ex|px|exat)$/i.test(o))) return ["SET", key, argv[2], "PXAT", String(kv.expireAt)];
    if (name === "incrbyfloat" && reply.t === "bulk") return ["SET", key, reply.v, "KEEPTTL"];
    if (name === "getdel") return ["DEL", key];
    if (name === "spop") return ["SREM", key, ...(reply.t === "bulk" ? [reply.v] : "v" in reply && Array.isArray(reply.v) ? (reply.v as Reply[]).map((x) => (x.t === "bulk" ? x.v : "")) : [])];
    return [argv[0].toUpperCase(), ...argv.slice(1)];
  }
}

/** evalExtractShebangFlags: the declared flags, null without a shebang, or the text of an error. */
function shebang(body: string): Flags | null | string {
  if (!body.startsWith("#!")) return null;
  const nl = body.indexOf("\n");
  if (nl === -1) return "ERR Invalid script shebang";
  const parts = splitArgs(body.slice(0, nl));
  if (!parts?.length) return "ERR Invalid engine in script shebang";
  if (parts[0] !== "#!lua") return `ERR Unexpected engine in script shebang: ${parts[0]}`;
  const flags: Flags = new Set();
  for (const p of parts.slice(1)) {
    if (!p.startsWith("flags=")) return `ERR Unknown lua shebang option: ${p}`;
    for (const f of p.slice(6).split(",")) {
      if (!FLAGS.includes(f)) return `ERR Unexpected flag in script shebang: ${f}`;
      flags.add(f);
    }
  }
  return flags;
}
const stripShebang = (s: string) => (s.startsWith("#!") ? s.slice(s.indexOf("\n")) : s);
/** luaExtractErrorInformation */
function errorText(v: LuaValue): string {
  if (v instanceof LuaTable) {
    const e = v.hash.get("err");
    return typeof e === "string" ? e : "ERR unknown error";
  }
  return `ERR ${v === undefined ? "nil" : typeof v === "boolean" ? String(v) : (toStr(v) ?? typeOf(v))}`;
}
