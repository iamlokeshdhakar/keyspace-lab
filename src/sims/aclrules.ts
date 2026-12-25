/**
 * ACL rules, read and applied the way acl.c does it: ACLSetUser, ACLSetSelector and
 * ACLSelectorCheckCmd. The commands, their categories and their key positions come from
 * src/commands/*.json at 8.12.2. Tests compare the answers with ACL DRYRUN on a real 7.0.15.
 */
import { globMatch, splitArgs } from "@/engine/util";

interface KeySpec {
  first: number;
  /** Relative to `first`, or counted from the end if negative. */
  last: number;
  step: number;
  /** What the command does with the key: R, W, both or neither (EXISTS and TYPE need any access). */
  use: string;
}
interface AclCommand {
  name: string;
  arity: number;
  cats: Set<string>;
  keys: KeySpec[] | "eval";
}

/* name, arity / categories / first,last,step:use of each key range */
const TABLE = `
get 2 / string read fast / 1,0,1:R
set -3 / string write slow / 1,0,1:set
setnx 3 / string write fast / 1,0,1:W
getdel 2 / string write fast / 1,0,1:RW
incr 2 / string write fast / 1,0,1:RW
append 3 / string write fast / 1,0,1:W
mget -2 / string read fast / 1,-1,1:R
mset -3 / string write slow / 1,-1,2:W
del -2 / keyspace write slow / 1,-1,1:W
unlink -2 / keyspace write fast / 1,-1,1:W
exists -2 / keyspace read fast / 1,-1,1:-
expire -3 / keyspace write fast / 1,0,1:W
persist 2 / keyspace write fast / 1,0,1:W
ttl 2 / keyspace read fast / 1,0,1:R
type 2 / keyspace read fast / 1,0,1:-
rename 3 / keyspace write slow / 1,0,1:RW 2,0,1:W
copy -3 / keyspace write slow / 1,0,1:R 2,0,1:W
hget 3 / hash read fast / 1,0,1:R
hset -4 / hash write fast / 1,0,1:W
hdel -3 / hash write fast / 1,0,1:W
hgetall 2 / hash read slow / 1,0,1:R
lpush -3 / list write fast / 1,0,1:W
rpush -3 / list write fast / 1,0,1:W
lpop -2 / list write fast / 1,0,1:RW
lrange 4 / list read slow / 1,0,1:R
lmove 5 / list write slow / 1,0,1:RW 2,0,1:W
blpop -3 / list write blocking slow / 1,-2,1:RW
sadd -3 / set write fast / 1,0,1:W
srem -3 / set write fast / 1,0,1:W
smembers 2 / set read slow / 1,0,1:R
sinterstore -3 / set write slow / 1,0,1:W 2,-1,1:R
zadd -4 / sortedset write fast / 1,0,1:W
zrange -4 / sortedset read slow / 1,0,1:R
zrem -3 / sortedset write fast / 1,0,1:W
xadd -5 / stream write fast / 1,0,1:W
xrange -4 / stream read slow / 1,0,1:R
publish 3 / pubsub fast
subscribe -2 / pubsub slow
psubscribe -2 / pubsub slow
spublish 3 / pubsub fast
keys 2 / keyspace dangerous read slow
scan -2 / keyspace read slow
randomkey 1 / keyspace read slow
dbsize 1 / keyspace read fast
flushall -1 / keyspace dangerous write slow
flushdb -1 / keyspace dangerous write slow
config|get -3 / admin dangerous slow
config|set -4 / admin dangerous slow
config|rewrite 2 / admin dangerous slow
config|resetstat 2 / admin dangerous slow
acl|list 2 / admin dangerous slow
acl|setuser -3 / admin dangerous slow
acl|whoami 2 / slow
client|list -2 / connection admin dangerous slow
client|kill -3 / connection admin dangerous slow
client|setname 3 / connection slow
info -1 / dangerous slow
ping -1 / connection fast
echo 2 / connection fast
select 2 / connection fast
debug -2 / admin dangerous slow
shutdown -1 / admin dangerous slow
monitor 1 / admin dangerous slow
save 1 / admin dangerous slow
bgsave -1 / admin dangerous slow
replicaof 3 / admin dangerous slow
slowlog|get -2 / admin dangerous slow
slowlog|reset 2 / admin dangerous slow
eval -3 / scripting slow / eval
function|load -3 / scripting write slow
function|flush -2 / scripting write slow
multi 1 / transaction fast
exec 1 / transaction slow
watch -2 / transaction fast / 1,-1,1:-
auth -2 / connection fast noauth
hello -1 / connection fast noauth`;
export const ACL_COMMANDS = new Map<string, AclCommand>(
  TABLE.trim()
    .split("\n")
    .map((l) => {
      const [head, cats, keys = ""] = l.split(" / ");
      const [name, arity] = head.split(" ");
      const specs = keys
        .split(" ")
        .filter(Boolean)
        .map((k) => {
          const [range, use] = k.split(":");
          const [first, last, step] = range.split(",").map(Number);
          return { first, last, step, use: use === "-" ? "" : use };
        });
      return [name, { name, arity: Number(arity), cats: new Set(cats.split(" ")), keys: keys === "eval" ? "eval" : specs }];
    }),
);
const CONTAINERS = new Set([...ACL_COMMANDS.keys()].filter((n) => n.includes("|")).map((n) => n.split("|")[0]));
/* The categories of 8.12.2, plus those that the bundled modules add. */
const CATEGORIES = new Set("keyspace read write set sortedset list hash string array bitmap hyperloglog geo stream pubsub admin fast slow blocking dangerous connection transaction scripting json search tdigest cms bloom cuckoo topk timeseries".split(" "));

export interface Selector {
  allCommands: boolean;
  allowed: Set<string>;
  /** "+select|0": a first argument of a command that is otherwise refused. */
  firstArgs: Record<string, string[]>;
  allKeys: boolean;
  keys: { pattern: string; read: boolean; write: boolean }[];
  allChannels: boolean;
  channels: string[];
}
export interface AclUser {
  on: boolean;
  nopass: boolean;
  passwords: string[];
  /** The first is the user's own, the rest were written in brackets. */
  selectors: Selector[];
}
export type AclParse = { ok: true; user: AclUser } | { ok: false; rule: string; error: string };

const newSelector = (): Selector => ({ allCommands: false, allowed: new Set(), firstArgs: {}, allKeys: false, keys: [], allChannels: false, channels: [] });
const UNKNOWN = "Unknown command or category name in ACL";
const SYNTAX = "Syntax error";
const afterAll = (what: string, reset: string, list: string) => `Adding a pattern after the * pattern (or the '${what}' flag) is not valid and does not have any effect. Try '${reset}' to start with an empty list of ${list}`;

/** The command itself, or every subcommand of a container such as config. */
const named = (n: string) => (ACL_COMMANDS.has(n) ? [n] : CONTAINERS.has(n) ? [...ACL_COMMANDS.keys()].filter((c) => c.startsWith(`${n}|`)) : null);

/** Applies one rule to a selector and returns an error message, or null. */
function setSelector(s: Selector, op: string): string | null {
  const o = op.toLowerCase();
  const allow = (names: string[], on: boolean) => {
    for (const n of names) {
      if (on) s.allowed.add(n);
      else s.allowed.delete(n);
      delete s.firstArgs[n];
    }
    if (!on) s.allCommands = false;
  };
  if (o === "allkeys" || o === "~*") Object.assign(s, { allKeys: true, keys: [] });
  else if (o === "resetkeys") Object.assign(s, { allKeys: false, keys: [] });
  else if (o === "allchannels" || o === "&*") Object.assign(s, { allChannels: true, channels: [] });
  else if (o === "resetchannels") Object.assign(s, { allChannels: false, channels: [] });
  else if (o === "allcommands" || o === "+@all") Object.assign(s, { allCommands: true, allowed: new Set(ACL_COMMANDS.keys()), firstArgs: {} });
  else if (o === "nocommands" || o === "-@all") Object.assign(s, { allCommands: false, allowed: new Set(), firstArgs: {} });
  else if (op[0] === "~" || op[0] === "%") {
    if (s.allKeys) return afterAll("allkeys", "resetkeys", "patterns");
    const m = op[0] === "~" ? ["", "RW", op.slice(1)] : /^%(r|w|rw|wr)~(.*)$/i.exec(op);
    if (!m) return SYNTAX;
    const [read, write] = [/r/i.test(m[1]), /w/i.test(m[1])];
    const old = s.keys.find((k) => k.pattern === m[2]);
    if (old) Object.assign(old, { read: old.read || read, write: old.write || write });
    else s.keys.push({ pattern: m[2], read, write });
  } else if (op[0] === "&") {
    if (s.allChannels) return afterAll("allchannels", "resetchannels", "channels");
    if (!s.channels.includes(op.slice(1))) s.channels.push(op.slice(1));
  } else if (/^[+-]@/.test(o)) {
    const cat = o.slice(2);
    if (!CATEGORIES.has(cat)) return UNKNOWN;
    allow([...ACL_COMMANDS.values()].filter((c) => c.cats.has(cat)).map((c) => c.name), o[0] === "+");
  } else if (/^[+-]/.test(o)) {
    const names = named(o.slice(1));
    if (names) allow(names, o[0] === "+");
    else {
      const [, cmd, arg] = /^\+([^|]+)\|([^|]*)$/.exec(o) ?? [];
      if (!cmd || !ACL_COMMANDS.has(cmd)) return UNKNOWN;
      if (!arg) return SYNTAX;
      s.firstArgs[cmd] = [...(s.firstArgs[cmd] ?? []), arg];
    }
  } else return SYNTAX;
  return null;
}

/** ACL SETUSER for a user that didn't exist: rules are applied from left to right. */
export function parseAcl(text: string): AclParse {
  const u: AclUser = { on: false, nopass: false, passwords: [], selectors: [newSelector()] };
  const words = text.trim().split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    let op = words[i];
    if (op[0] === "(") {
      while (!op.endsWith(")") && i + 1 < words.length) op += ` ${words[++i]}`;
      if (!op.endsWith(")")) return { ok: false, rule: op, error: "Unmatched parenthesis in acl selector" };
      const s = newSelector();
      for (const r of op.slice(1, -1).trim().split(/\s+/).filter(Boolean)) {
        const error = setSelector(s, r);
        if (error) return { ok: false, rule: op, error };
      }
      u.selectors.push(s);
      continue;
    }
    const o = op.toLowerCase();
    if (o === "on" || o === "off") u.on = o === "on";
    else if (o === "nopass") Object.assign(u, { nopass: true, passwords: [] });
    else if (o === "resetpass") Object.assign(u, { nopass: false, passwords: [] });
    else if (o === "clearselectors") u.selectors.length = 1;
    else if (o === "reset") Object.assign(u, { on: false, nopass: false, passwords: [], selectors: [newSelector()] });
    else if (o === "sanitize-payload" || o === "skip-sanitize-payload") continue;
    else if (op[0] === ">" || op[0] === "#") {
      if (op[0] === "#" && !/^#[0-9a-f]{64}$/.test(op)) return { ok: false, rule: op, error: "The password hash must be exactly 64 characters and contain only lowercase hexadecimal characters" };
      Object.assign(u, { nopass: false, passwords: [...u.passwords.filter((p) => p !== op), op] });
    } else if (op[0] === "<" || op[0] === "!") {
      const p = (op[0] === "<" ? ">" : "#") + op.slice(1);
      if (!u.passwords.includes(p)) return { ok: false, rule: op, error: "The password you are trying to remove from the user does not exist" };
      u.passwords = u.passwords.filter((x) => x !== p);
    } else {
      const error = setSelector(u.selectors[0], op);
      if (error) return { ok: false, rule: op, error };
    }
  }
  return { ok: true, user: u };
}

function lookup(argv: string[]): AclCommand | undefined {
  const n = argv[0].toLowerCase();
  return ACL_COMMANDS.get(CONTAINERS.has(n) ? `${n}|${(argv[1] ?? "").toLowerCase()}` : n);
}
function keysOf(c: AclCommand, argv: string[]): { key: string; read: boolean; write: boolean }[] {
  if (c.keys === "eval") return argv.slice(3, 3 + (Number(argv[2]) || 0)).map((key) => ({ key, read: true, write: true }));
  return c.keys.flatMap((k) => {
    const last = k.last >= 0 ? k.first + k.last : argv.length + k.last;
    // SET reads the old value only when it is asked for it.
    const use = k.use === "set" ? (argv.slice(3).some((a) => /^get$/i.test(a)) ? "RW" : "W") : k.use;
    return argv.filter((_, i) => i >= k.first && i <= last && (i - k.first) % k.step === 0).map((key) => ({ key, read: use.includes("R"), write: use.includes("W") }));
  });
}
/** stringmatchlen() in util.c: an empty name matches only an empty pattern, not even a star. */
const covers = (pattern: string, name: string) => (name === "" ? pattern === "" : globMatch(pattern, name));
const CHANNELS = /^s?(publish|subscribe)$|^psubscribe$/;

export interface AclVerdict {
  ok: boolean;
  why: "ok" | "command" | "key" | "channel" | "unknown" | "arity";
  text: string;
}
/** What ACL DRYRUN answers for a command line. */
export function aclCheck(u: AclUser, line: string): AclVerdict {
  const argv = splitArgs(line) ?? [];
  const cmd = argv.length ? lookup(argv) : undefined;
  if (!cmd) return { ok: false, why: "unknown", text: argv.length ? `This lab doesn't know ${argv[0].toUpperCase()}.` : "Type a command." };
  if (cmd.arity > 0 ? argv.length !== cmd.arity : argv.length < -cmd.arity) return { ok: false, why: "arity", text: `Wrong number of arguments for ${cmd.name}.` };
  const no = { command: `No permission to run ${cmd.name}`, key: "No permission for the key", channel: "No permission for the channel" };
  const RANK = { command: 1, key: 2, channel: 3 };
  let worst: { why: "command" | "key" | "channel"; at: string } = { why: "command", at: "" };
  for (const s of u.selectors) {
    const d = checkSelector(s, cmd, argv);
    if (!d) return { ok: true, why: "ok", text: "OK" };
    if (RANK[d.why] >= RANK[worst.why]) worst = d;
  }
  return { ok: false, why: worst.why, text: `${no[worst.why]}${worst.why === "command" ? "" : ` ${worst.at}`}` };
}
function checkSelector(s: Selector, cmd: AclCommand, argv: string[]): { why: "command" | "key" | "channel"; at: string } | null {
  if (!s.allCommands && !cmd.cats.has("noauth") && !s.allowed.has(cmd.name) && !s.firstArgs[cmd.name]?.includes((argv[1] ?? "").toLowerCase())) return { why: "command", at: "" };
  if (!s.allKeys)
    for (const k of keysOf(cmd, argv))
      if (!s.keys.some((p) => (!k.read || p.read) && (!k.write || p.write) && covers(p.pattern, k.key))) return { why: "key", at: k.key };
  if (!s.allChannels && CHANNELS.test(cmd.name)) {
    // PSUBSCRIBE needs the very same pattern in the rules, not one that covers it.
    const pattern = cmd.name === "psubscribe";
    for (const ch of argv.slice(1, /publish$/.test(cmd.name) ? 2 : undefined))
      if (!s.channels.some((p) => (pattern ? p === ch : covers(p, ch)))) return { why: "channel", at: ch };
  }
  return null;
}

/** The task in the lab: a service that keeps carts. */
export const CART_NEEDS = ["HGETALL cart:7", "HSET cart:7 apples 3", "EXPIRE cart:7 600", "GET config:prices", "PUBLISH cart-events paid"];
export const CART_MUST_NOT = ["SET config:prices 0", "GET session:9", "FLUSHALL", "KEYS *", "SCAN 0", "CONFIG SET dir /tmp", "PUBLISH admin stop"];
