/**
 * The incident room: a server with a hidden fault, commands whose output is calculated
 * from that fault, and fixes that change the traffic. Field names follow INFO, SLOWLOG GET,
 * HOTKEYS GET, CLIENT LIST and redis-cli --bigkeys in Redis 8.12. Every cost, rate and the
 * latency formula are assumptions of the model. A seed picks the fault and the names.
 */
import { makeRng } from "@/engine/util";

export type IncidentKind = "bigkey" | "hotkey" | "connections" | "overload" | "mixed";
export type CauseId = "big-read" | "big-del" | "hot" | "pool" | "leak" | "script" | "fork" | "network";
export type FixId = "fields" | "unlink" | "local" | "replicas" | "copies" | "maxclients" | "pool" | "timeout" | "steps" | "smaller" | "restart";
export type DiagId = "stats" | "clients" | "commandstats" | "slowlog" | "hotkeys" | "bigkeys" | "clientlist" | "persistence";

export const CAUSES: [CauseId, string][] = [
  ["big-read", "A command reads all of a very big key"],
  ["big-del", "Deleting a very big key stops the main thread"],
  ["hot", "One key is read more often than one main thread can answer"],
  ["pool", "The pools want more connections than maxclients allows"],
  ["leak", "A program opens connections and never closes them"],
  ["script", "A long script stops the main thread"],
  ["fork", "Making the copy for a snapshot stops the main thread"],
  ["network", "The network is full"],
];
export const FIXES: [FixId, string][] = [
  ["fields", "Read only the fields that you need (HMGET)"],
  ["unlink", "Delete with UNLINK"],
  ["local", "Keep the busiest key in the program for one second"],
  ["replicas", "Add two replicas and read from all three servers"],
  ["copies", "Keep eight copies of the busiest key on this server"],
  ["maxclients", "CONFIG SET maxclients 20000"],
  ["pool", "Give each program a pool of 40 connections"],
  ["timeout", "CONFIG SET timeout 300, to close quiet connections"],
  ["steps", "Cut the script into many short ones"],
  ["smaller", "Compress the big value"],
  ["restart", "Restart Redis"],
];
export const DIAGS: [DiagId, string][] = [
  ["stats", "INFO stats"],
  ["clients", "INFO clients"],
  ["commandstats", "INFO commandstats"],
  ["slowlog", "SLOWLOG GET 3"],
  ["hotkeys", "HOTKEYS START METRICS 1 CPU, then GET"],
  ["bigkeys", "redis-cli --bigkeys"],
  ["clientlist", "CLIENT LIST"],
  ["persistence", "INFO persistence"],
];

export interface Load {
  key: string;
  /** A pattern over many keys, like session:*, rather than one key. */
  many: boolean;
  cmd: string;
  perSec: number;
  /** Execution time, in microseconds. */
  usec: number;
  replyBytes: number;
  read: boolean;
}
export interface World {
  cause: CauseId;
  loads: Load[];
  bigKeys: { key: string; type: "string" | "hash" | "list" | "set" | "zset"; size: number }[];
  keyCount: number;
  hosts: number;
  pool: number;
  leaked: number;
  leakPerMin: number;
  maxclients: number;
  /** ulimit -n of the process. maxclients can't go above it minus 32. */
  fdLimit: number;
  timeout: number;
  /** The application's command timeout. */
  appTimeoutMs: number;
}
export interface Health {
  utilisation: number;
  opsPerSec: number;
  p99Ms: number;
  p999Ms: number;
  timeoutsPerSec: number;
  rejectedPerSec: number;
  connected: number;
  outKbps: number;
  /** Minutes until a leak reaches maxclients again, or null. */
  minutesToLimit: number | null;
}

/** Reading, parsing and writing a reply on the main thread, added to every command. */
export const OVERHEAD_US = 6;
const RTT_MS = 0.25;
/** 1 Gbit/s. */
export const LINE_BYTES = 125_000_000;

const background = (): Load[] => [
  { key: "session:*", many: true, cmd: "get", perSec: 30000, usec: 1, replyBytes: 300, read: true },
  { key: "session:*", many: true, cmd: "set", perSec: 8000, usec: 2, replyBytes: 5, read: false },
  { key: "product:*", many: true, cmd: "hget", perSec: 12000, usec: 1, replyBytes: 120, read: true },
  { key: "stats:views", many: false, cmd: "incr", perSec: 2000, usec: 1, replyBytes: 8, read: false },
];

export function makeWorld(kind: IncidentKind, seed: number): World {
  const rng = makeRng(seed * 7919 + 13);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rng() * xs.length)];
  const options: Record<IncidentKind, CauseId[]> = { bigkey: ["big-read", "big-del"], hotkey: ["hot"], connections: ["pool", "leak"], overload: ["script", "network"], mixed: ["big-read", "big-del", "hot", "pool", "leak", "script", "network"] };
  const cause = pick(options[kind]);
  const w: World = {
    cause,
    loads: background(),
    bigKeys: [
      { key: "session:7f3a", type: "string", size: 2048 },
      { key: "product:88123", type: "hash", size: 31 },
      { key: "feed:42", type: "list", size: 500 },
    ],
    keyCount: 2_400_000,
    hosts: 40,
    pool: 50,
    leaked: 0,
    leakPerMin: 0,
    maxclients: 10000,
    fdLimit: 10032,
    timeout: 0,
    appTimeoutMs: 50,
  };
  if (cause === "big-read") {
    const key = pick(["catalog:all", "menu:v2", "prices:eu"]);
    const fields = pick([900_000, 1_200_000, 1_500_000]);
    w.loads.push({ key, many: false, cmd: "hgetall", perSec: 2, usec: Math.round(fields * 0.07), replyBytes: fields * 26, read: true });
    w.bigKeys[1] = { key, type: "hash", size: fields };
  } else if (cause === "big-del") {
    const key = `tmp:import:${pick(["20261221", "20261222", "batch7"])}`;
    const members = pick([1_800_000, 2_000_000, 2_500_000]);
    w.loads.push({ key, many: false, cmd: "del", perSec: 1 / 30, usec: Math.round(members * 0.1), replyBytes: 4, read: false });
    w.bigKeys.push({ key, type: "set", size: members });
  } else if (cause === "hot") {
    const key = pick(["flag:checkout", "config:pricing", "banner:home"]);
    w.loads.push({ key, many: false, cmd: "get", perSec: pick([130_000, 140_000, 150_000]), usec: 1, replyBytes: 90, read: true });
  } else if (cause === "pool") {
    w.hosts = 80;
    w.pool = pick([140, 150, 160]);
  } else if (cause === "leak") {
    w.leaked = 6100 + Math.floor(rng() * 300);
    w.leakPerMin = 20;
    w.pool = 100;
  } else if (cause === "script") {
    const key = pick(["cleanup.lua", "report.lua", "rank.lua"]);
    w.loads.push({ key, many: false, cmd: "eval", perSec: 1 / 10, usec: pick([140_000, 180_000, 240_000]), replyBytes: 8, read: false });
  } else if (cause === "network") {
    const key = pick(["home:products", "home:teaser", "menu:all"]);
    const size = pick([1_500_000, 1_800_000, 2_000_000]);
    w.loads.push({ key, many: false, cmd: "get", perSec: 90, usec: 90, replyBytes: size, read: true });
    w.bigKeys[0] = { key, type: "string", size };
  }
  return w;
}

const ms = (us: number) => us / 1000;
export function health(w: World): Health {
  const offered = w.loads.reduce((n, l) => n + l.perSec, 0);
  const rho = w.loads.reduce((n, l) => n + (l.perSec * (l.usec + OVERHEAD_US)) / 1e6, 0);
  const long = w.loads.filter((l) => l.usec >= 1000);
  const fast = w.loads.filter((l) => l.usec < 1000);
  const fastRate = fast.reduce((n, l) => n + l.perSec, 0);
  const sFast = fast.reduce((n, l) => n + l.perSec * (l.usec + OVERHEAD_US), 0) / (fastRate || 1);
  const blocked = long.reduce((n, l) => n + (l.perSec * l.usec) / 1e6, 0);
  const worst = Math.max(0, ...long.map((l) => l.usec));
  // Waiting behind ordinary commands: the exponential tail of an M/M/1 queue at this load.
  const tail = (q: number) => (rho >= 1 ? Infinity : sFast * Math.log(1 / (1 - q)) * (rho / (1 - rho)));
  // Waiting behind a long command: a request that lands inside one waits for the rest of it.
  const stuck = (q: number) => (blocked > 1 - q ? worst * (1 - (1 - q) / blocked) : 0);
  const at = (q: number) => (rho >= 1 || line >= 1 ? w.appTimeoutMs : Math.min(w.appTimeoutMs, RTT_MS + ms(sFast + tail(q) + stuck(q))));
  const over = long.reduce((n, l) => n + (l.perSec * Math.max(0, l.usec - w.appTimeoutMs * 1000)) / 1e6, 0);
  // A line with 1 Gbit/s. When it is full, answers pile up and clients give up.
  const bytes = w.loads.reduce((n, l) => n + l.perSec * l.replyBytes, 0);
  const line = bytes / LINE_BYTES;
  const want = w.hosts * w.pool + w.leaked;
  const connected = Math.min(w.maxclients, want);
  const short = want - w.maxclients;
  const rejectedPerSec = short > 0 ? Math.round(Math.min(short, w.hosts * w.pool) * 0.1) : 0;
  const served = offered / Math.max(1, rho, line);
  return {
    utilisation: rho,
    opsPerSec: Math.round(served),
    p99Ms: at(0.99),
    p999Ms: at(0.999),
    timeoutsPerSec: Math.round(rho >= 1 || line >= 1 ? offered - served : offered * over),
    rejectedPerSec,
    connected,
    outKbps: Math.round(w.loads.reduce((n, l) => n + (l.perSec * l.replyBytes) / Math.max(1, rho, line) / 1024, 0)),
    minutesToLimit: short <= 0 && w.leakPerMin > 0 && w.timeout === 0 ? Math.round(-short / w.leakPerMin) : null,
  };
}

/** The world after a fix, and what the operator saw while applying it. */
export function applyFix(w0: World, fix: FixId): { world: World; note: string } {
  const w: World = { ...w0, loads: w0.loads.map((l) => ({ ...l })) };
  switch (fix) {
    case "fields": {
      const hit = w.loads.filter((l) => ["hgetall", "smembers", "lrange"].includes(l.cmd));
      for (const l of hit) Object.assign(l, { cmd: "hmget", usec: 3, replyBytes: 200 });
      return { world: w, note: hit.length ? `The program now reads only a few fields of ${hit.map((l) => l.key).join(", ")}.` : "No command reads all fields of a big key. So nothing changes." };
    }
    case "unlink": {
      const hit = w.loads.filter((l) => l.cmd === "del" && l.usec >= 1000);
      for (const l of hit) Object.assign(l, { cmd: "unlink", usec: 5 });
      return { world: w, note: hit.length ? "The key is gone at once, and a background thread gives back the memory." : "There is no slow DEL. So nothing changes." };
    }
    case "local": {
      const single = w.loads.filter((l) => l.read && !l.many).sort((a, b) => b.perSec - a.perSec)[0];
      if (single) single.perSec /= 10;
      return { world: w, note: single ? `9 of 10 reads of ${single.key} are now answered in the program itself. The value can be one second old.` : "No single key is read often enough." };
    }
    case "replicas":
      for (const l of w.loads) if (l.read) l.perSec /= 3;
      return { world: w, note: "This server now has a third of the reads, and still all writes. A replica can answer with a value that is a moment old." };
    case "copies":
      return { world: w, note: "Eight names, but still one main thread. It has the same work as before." };
    case "maxclients":
      return { world: w, note: `(error) ERR CONFIG SET failed (possibly related to argument 'maxclients') - The operating system is not able to handle the specified number of clients, try with ${w.fdLimit - 32}` };
    case "pool":
      w.pool = Math.min(w.pool, 40);
      return { world: w, note: `Each of the ${w.hosts} programs now has at most ${w.pool} connections.` };
    case "timeout":
      w.timeout = 300;
      if (w.leakPerMin) w.leaked = w.leakPerMin * 5;
      return { world: w, note: w.leakPerMin ? "Redis closes connections that are quiet for more than 300 seconds. The forgotten ones have been quiet for hours." : "The connections of the pools are in use, so hardly any is quiet for that long." };
    case "steps": {
      const hit = w.loads.filter((l) => l.cmd === "eval");
      for (const l of hit) Object.assign(l, { perSec: l.perSec * Math.ceil(l.usec / 500), usec: 500 });
      return { world: w, note: hit.length ? "Each short script now runs for half a millisecond, and the others get their turn in between." : "No long script is running. So nothing changes." };
    }
    case "smaller": {
      const hit = w.loads.filter((l) => l.replyBytes >= 1_000_000 && l.cmd === "get");
      for (const l of hit) l.replyBytes /= 8;
      return { world: w, note: hit.length ? `${hit[0].key} is now eight times smaller. The program unpacks it.` : "There is no big value that is read with GET. So nothing changes." };
    }
    case "restart":
      w.leaked = 0;
      return { world: w, note: "All clients connect again. The keys, the requests and the programs are the same as before." };
  }
}

/* ------------------------------------------------------------- diagnostics */

export interface IncidentState {
  kind: IncidentKind;
  seed: number;
  world: World;
  /** Seconds since the alert. Each diagnostic takes ten. */
  clock: number;
  used: { id: DiagId; at: number; out: string[] }[];
  answer: { cause: CauseId; fix: FixId; right: boolean; before: Health; after: Health; note: string } | null;
}
export type IncidentAction = { type: "run"; id: DiagId } | { type: "answer"; cause: CauseId; fix: FixId } | { type: "next" } | { type: "reset" };

export const initIncident = (kind: IncidentKind, seed = 1): IncidentState => ({ kind, seed, world: makeWorld(kind, seed), clock: 0, used: [], answer: null });
const UPTIME = 86400 * 12;

export function diagnose(w: World, id: DiagId, clock: number): string[] {
  const h = health(w);
  const t = UPTIME + clock;
  const share = h.utilisation >= 1 ? 1 / h.utilisation : 1;
  const counted = (l: Load) => Math.round(l.perSec * share * t);
  switch (id) {
    case "stats":
      return [
        `total_connections_received:${Math.round(410000 + 0.3 * t + h.rejectedPerSec * Math.min(t, 1800 + clock))}`,
        `total_commands_processed:${w.loads.reduce((n, l) => n + counted(l), 0)}`,
        `instantaneous_ops_per_sec:${h.opsPerSec}`,
        `instantaneous_output_kbps:${h.outKbps}`,
        `rejected_connections:${Math.round(h.rejectedPerSec * Math.min(t, 1800 + clock))}`,
        "evicted_keys:0",
        `latest_fork_usec:${w.keyCount > 0 ? 2140 : 0}`,
      ];
    case "clients":
      return [`connected_clients:${h.connected}`, `maxclients:${w.maxclients}`, "blocked_clients:0", "client_recent_max_output_buffer:20504"];
    case "commandstats": {
      const by = new Map<string, { calls: number; usec: number }>();
      for (const l of w.loads) {
        const c = by.get(l.cmd) ?? { calls: 0, usec: 0 };
        by.set(l.cmd, { calls: c.calls + counted(l), usec: c.usec + counted(l) * l.usec });
      }
      return [...by].map(([n, c]) => `cmdstat_${n}:calls=${c.calls},usec=${c.usec},usec_per_call=${(c.usec / (c.calls || 1)).toFixed(2)},rejected_calls=0,failed_calls=0`);
    }
    case "slowlog": {
      const long = w.loads.filter((l) => l.usec >= 10000);
      if (!long.length) return ["(empty array)"];
      const l = long[0];
      const gap = Math.max(1, Math.round(1 / l.perSec));
      return [0, 1, 2].map((i) => `${9400 - i}) ${1797907200 + t - i * gap} | ${l.usec} µs | ${l.cmd.toUpperCase()} ${l.key} | 10.0.${3 + i}.21:4${i}112 | worker | 2 | ${l.usec}`);
    }
    case "hotkeys": {
      const per = w.loads.flatMap((l) => (l.many ? [{ key: l.key.replace("*", "1041"), us: (l.perSec * l.usec * 10) / 50000 }] : [{ key: l.key, us: l.perSec * l.usec * 10 * share }]));
      const merged = new Map<string, number>();
      for (const p of per) merged.set(p.key, (merged.get(p.key) ?? 0) + p.us);
      const top = [...merged].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const all = w.loads.reduce((n, l) => n + l.perSec * l.usec * 10 * share, 0);
      return [`all-commands-all-slots-us: ${Math.round(all)}`, "collection-duration-ms: 10000", ...top.map(([k, v]) => `by-cpu-time-us: ${k} ${Math.round(v)}  (${((v / all) * 100).toFixed(1)}%)`)];
    }
    case "bigkeys":
      return [`Sampled ${w.keyCount} keys in the keyspace!`, ...w.bigKeys.map((b) => `Biggest ${b.type.padStart(6)} found ${b.key} has ${b.size} ${{ string: "bytes", hash: "fields", list: "items", set: "members", zset: "members" }[b.type]}`)];
    case "clientlist": {
      const leak = w.leaked > 0;
      const line = (i: number, idle: number, age: number, name: string, cmd: string) => `id=${88000 + i} addr=10.0.${(i % 9) + 1}.${20 + i}:5${i}100 name=${name} age=${age} idle=${idle} flags=N db=0 qbuf=0 omem=0 tot-mem=22400 cmd=${cmd}`;
      return [line(1, 0, 600, "api", "get"), leak ? line(2, 51200, 51300, "report-job", "get") : line(2, 0, 590, "api", "hget"), leak ? line(3, 50900, 51000, "report-job", "get") : line(3, 1, 580, "api", "set"), `… ${h.connected - 3} more lines`];
    }
    case "persistence":
      return ["loading:0", "rdb_bgsave_in_progress:0", "rdb_last_bgsave_status:ok", "rdb_last_bgsave_time_sec:3", "aof_enabled:0"];
  }
}

export function incidentReducer(s: IncidentState, a: IncidentAction): IncidentState {
  switch (a.type) {
    case "reset":
      return initIncident(s.kind, 1);
    case "next":
      return initIncident(s.kind, s.seed + 1);
    case "run": {
      if (s.answer) return s;
      const clock = s.clock + 10;
      return { ...s, clock, used: [...s.used, { id: a.id, at: clock, out: diagnose(s.world, a.id, clock) }] };
    }
    case "answer": {
      if (s.answer) return s;
      const { world, note } = applyFix(s.world, a.fix);
      return { ...s, answer: { cause: a.cause, fix: a.fix, right: a.cause === s.world.cause, before: health(s.world), after: health(world), note } };
    }
  }
}

/** The alert says what users feel, never why. */
export function symptom(w: World): string {
  const h = health(w);
  if (h.rejectedPerSec > 0) return `The programs report the error "ERR max number of clients reached", about ${h.rejectedPerSec} times in a second. Commands that get through are quick.`;
  if (w.cause === "big-del" || w.cause === "script") return `About every ${w.cause === "script" ? 10 : 30} seconds, many requests fail at the same moment. In between, everything is quick.`;
  return `The slow requests (p99) need ${h.p99Ms.toFixed(0)} ms and not 0.5 ms as usual. About ${h.timeoutsPerSec.toLocaleString("en-US")} requests in a second get no answer in time.`;
}
/** A fix worked when no client times out or is refused, and the p99.9 is back under 5 ms. */
export const healthy = (h: Health) => h.timeoutsPerSec === 0 && h.rejectedPerSec === 0 && h.p999Ms < 5;
