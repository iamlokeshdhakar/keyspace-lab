/**
 * The workload playground: one Redis main thread as a first-come, first-served queue, the
 * slow log and latency monitor bookkeeping of call() and slowlog.c, and the sampled top-k of
 * HOTKEYS (hotkeys.c). Every function is pure: randomness comes from a seed.
 * Costs of commands are inputs or stated assumptions, never measurements.
 */
import { makeRng } from "@/engine/util";

/* ------------------------------------------------------------------ queue */

export type Loop = "open" | "closed";
export interface QueueParams {
  /** Requests per second the load generator wants to send. */
  rate: number;
  /** Execution time of an ordinary command, in microseconds. */
  serviceUs: number;
  /** Percentage of commands that are slow. */
  slowShare: number;
  slowUs: number;
  loop: Loop;
  /** Connections of the closed-loop generator. Each waits for its reply before sending again. */
  clients: number;
  /** Network round trip, split evenly between request and reply. */
  rttUs: number;
  durationMs: number;
  seed: number;
}
export interface LatencySummary {
  n: number;
  mean: number;
  p50: number;
  p90: number;
  p99: number;
  p999: number;
  max: number;
}
export interface QueueResult {
  /** What the generator recorded: from the moment it sent each request. */
  recorded: LatencySummary;
  /** From the moment each request should have been sent. Equal to `recorded` in an open loop. */
  intended: LatencySummary;
  /** Requests the generator wanted to send in the run, and those it really sent. */
  wanted: number;
  sent: number;
  throughput: number;
  utilisation: number;
  /** Mean time spent waiting for the thread, before execution. */
  meanWaitUs: number;
  histogram: { upTo: number; count: number }[];
  /** The arrival rate is at or above what the thread can serve. */
  overloaded: boolean;
}

export const DEFAULT_QUEUE: QueueParams = { rate: 20000, serviceUs: 20, slowShare: 0, slowUs: 5000, loop: "open", clients: 50, rttUs: 100, durationMs: 1000, seed: 7 };
/** Requests a run may simulate, so the page stays quick. */
export const MAX_REQUESTS = 60000;

/** Nearest-rank percentile of a sorted array. */
export function pct(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}
export function summarise(values: number[]): LatencySummary {
  const s = [...values].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / (s.length || 1);
  return { n: s.length, mean, p50: pct(s, 50), p90: pct(s, 90), p99: pct(s, 99), p999: pct(s, 99.9), max: s[s.length - 1] ?? 0 };
}
/** Buckets of powers of two microseconds, like LATENCY HISTOGRAM. */
export function log2Histogram(values: number[]): { upTo: number; count: number }[] {
  const out: { upTo: number; count: number }[] = [];
  for (const v of values) {
    const upTo = 2 ** Math.max(0, Math.ceil(Math.log2(Math.max(1, v))));
    const b = out.find((x) => x.upTo === upTo);
    if (b) b.count++;
    else out.push({ upTo, count: 1 });
  }
  return out.sort((a, b) => a.upTo - b.upTo);
}
/** Mean service time, including the slow share. */
export const meanServiceUs = (p: QueueParams) => p.serviceUs * (1 - p.slowShare / 100) + p.slowUs * (p.slowShare / 100);
/** Offered load: arrivals times mean service time. At 1 or more the queue grows without end. */
export const offeredLoad = (p: QueueParams) => (p.rate * meanServiceUs(p)) / 1e6;
/** Queueing theory for random arrivals and one fixed service time (M/D/1): mean wait = ρS / 2(1 − ρ). */
export function md1WaitUs(rate: number, serviceUs: number): number {
  const rho = (rate * serviceUs) / 1e6;
  return rho >= 1 ? Infinity : (rho * serviceUs) / (2 * (1 - rho));
}

export function runQueue(p: QueueParams): QueueResult {
  const rng = makeRng(p.seed);
  const half = p.rttUs / 2;
  const horizon = p.durationMs * 1000;
  const service = () => (rng() * 100 < p.slowShare ? p.slowUs : p.serviceUs);
  const recorded: number[] = [];
  const intended: number[] = [];
  const waits: number[] = [];
  let free = 0;
  let busy = 0;
  let wanted = 0;
  let lastReply = 0;
  const serve = (arrive: number) => {
    const start = Math.max(arrive, free);
    const s = service();
    waits.push(start - arrive);
    free = start + s;
    busy += s;
    return free + half;
  };
  if (p.loop === "open") {
    // Poisson arrivals that don't care whether earlier requests were answered.
    let t = 0;
    while (recorded.length < MAX_REQUESTS) {
      t += (-Math.log(1 - rng()) * 1e6) / p.rate;
      if (t > horizon) break;
      const reply = serve(t + half);
      recorded.push(reply - t);
      intended.push(reply - t);
      lastReply = reply;
    }
    wanted = recorded.length;
  } else {
    // Each connection has a schedule but can't send before its previous reply arrives.
    const gap = (1e6 * p.clients) / p.rate;
    const due = Array.from({ length: p.clients }, (_, c) => (c * gap) / p.clients);
    const readyAt = new Array<number>(p.clients).fill(0);
    wanted = Math.floor((horizon * p.rate) / 1e6);
    while (recorded.length < MAX_REQUESTS) {
      let c = -1;
      let best = Infinity;
      for (let i = 0; i < p.clients; i++) {
        const send = Math.max(due[i], readyAt[i]);
        if (send < best) {
          best = send;
          c = i;
        }
      }
      if (best > horizon - 1e-6) break;
      const reply = serve(best + half);
      recorded.push(reply - best);
      intended.push(reply - due[c]);
      readyAt[c] = reply;
      due[c] += gap;
      lastReply = Math.max(lastReply, reply);
    }
  }
  // A run cut short by MAX_REQUESTS is measured over the time it really covered.
  const span = recorded.length >= MAX_REQUESTS ? lastReply : Math.max(horizon, lastReply);
  return {
    recorded: summarise(recorded),
    intended: summarise(intended),
    wanted,
    sent: recorded.length,
    throughput: (recorded.length * 1e6) / span,
    utilisation: busy / span,
    meanWaitUs: waits.reduce((a, b) => a + b, 0) / (waits.length || 1),
    histogram: log2Histogram(intended),
    overloaded: offeredLoad(p) >= 1,
  };
}

/* ---------------------------------------------------------------- slowlog */

export interface CmdSpec {
  id: string;
  argv: string[];
  /** Execution time on the main thread, in microseconds (an assumption of this lab). */
  usec: number;
  /** Has the FAST flag, so the latency monitor files it as fast-command. */
  fast: boolean;
  /** Time spent blocked before it could run, which no counter includes. */
  blockedMs?: number;
  why: string;
}
const members = Array.from({ length: 40 }, (_, i) => `m${i + 1}`);
export const SLOW_COMMANDS: CmdSpec[] = [
  { id: "get", argv: ["GET", "user:1"], usec: 2, fast: true, why: "One lookup in the keyspace." },
  { id: "lrange", argv: ["LRANGE", "events", "0", "-1"], usec: 10000, fast: false, why: "Copies 50,000 elements into the reply: 0.2 µs each in this lab." },
  { id: "hgetall", argv: ["HGETALL", "catalog"], usec: 40000, fast: false, why: "200,000 fields and values into the reply." },
  { id: "keys", argv: ["KEYS", "*"], usec: 100000, fast: false, why: "Visits all 1,000,000 keys, 0.1 µs each in this lab." },
  { id: "del", argv: ["DEL", "big:hash"], usec: 150000, fast: false, why: "Frees 1,000,000 fields on the main thread." },
  { id: "unlink", argv: ["UNLINK", "big:hash"], usec: 5, fast: true, why: "Unlinks the key and hands the freeing to a background thread." },
  { id: "sadd", argv: ["SADD", "tags", ...members], usec: 12, fast: true, why: "42 arguments: the slow log keeps 32 of them." },
  { id: "blpop", argv: ["BLPOP", "jobs", "5"], usec: 3, fast: false, blockedMs: 5000, why: "Waited 5 s for a job, then ran in 3 µs." },
];

export interface SlowEntry {
  id: number;
  time: number;
  duration: number;
  args: string[];
  client: string;
  name: string;
  argc: number;
  cpu: number;
}
export interface SlowState {
  clock: number;
  threshold: number;
  maxLen: number;
  latencyMs: number;
  offCpuTracking: boolean;
  /** Off-CPU time the host takes from each command right now (a noisy neighbour), in µs. */
  stealUs: number;
  nextId: number;
  entries: SlowEntry[];
  latency: Record<string, { last: number; latest: number; max: number }>;
  stats: Record<string, { calls: number; usec: number; slow: number; slowSum: number; slowMax: number }>;
  offCpuEvents: number;
  messages: { text: string; kind: "info" | "good" | "bad" }[];
}
export type SlowAction =
  | { type: "run"; id: string }
  | { type: "threshold"; value: number }
  | { type: "maxLen"; value: number }
  | { type: "latency"; value: number }
  | { type: "offcpu"; on: boolean }
  | { type: "steal"; value: number }
  | { type: "slowlog-reset" }
  | { type: "reset" };

export const initSlow = (): SlowState => ({
  clock: 1767225600,
  threshold: 10000,
  maxLen: 128,
  latencyMs: 0,
  offCpuTracking: true,
  stealUs: 0,
  nextId: 0,
  entries: [],
  latency: {},
  stats: {},
  offCpuEvents: 0,
  messages: [],
});
/** CPU_STARVATION_MIN_OFFCPU_US in slowlog.c: shorter commands aren't measured. */
export const OFFCPU_FLOOR_US = 10000;

/** What slowlogCreateEntry keeps of the arguments. */
export function trimArgs(argv: string[], maxArgc = 32, maxLen = 128): string[] {
  const n = Math.min(argv.length, maxArgc);
  return argv.slice(0, n).map((a, j) => (n !== argv.length && j === n - 1 ? `... (${argv.length - n + 1} more arguments)` : a.length > maxLen ? `${a.slice(0, maxLen)}... (${a.length - maxLen} more bytes)` : a));
}

export function slowReducer(s: SlowState, a: SlowAction): SlowState {
  const say = (text: string, kind: "info" | "good" | "bad" = "info") => [...s.messages, { text, kind }].slice(-30);
  switch (a.type) {
    case "reset":
      return initSlow();
    case "threshold":
      return { ...s, threshold: a.value, messages: say(`CONFIG SET slowlog-log-slower-than ${a.value}`) };
    case "maxLen":
      return { ...s, maxLen: a.value, entries: s.entries.slice(0, a.value), messages: say(`CONFIG SET slowlog-max-len ${a.value}`) };
    case "latency":
      return { ...s, latencyMs: a.value, messages: say(`CONFIG SET latency-monitor-threshold ${a.value}`) };
    case "offcpu":
      return { ...s, offCpuTracking: a.on, messages: say(`CONFIG SET off-cpu-tracking ${a.on ? "yes" : "no"}`) };
    case "steal":
      return { ...s, stealUs: a.value };
    case "slowlog-reset":
      return { ...s, entries: [], messages: say("SLOWLOG RESET") };
    case "run": {
      const c = SLOW_COMMANDS.find((x) => x.id === a.id);
      if (!c) return s;
      const clock = s.clock + 1 + (c.blockedMs ? Math.round(c.blockedMs / 1000) : 0);
      // Blocked time is never part of c->duration. Stolen CPU time is: it's wall time.
      const duration = c.usec + s.stealUs;
      const name = c.argv[0].toLowerCase();
      const st = s.stats[name] ?? { calls: 0, usec: 0, slow: 0, slowSum: 0, slowMax: 0 };
      const logged = s.threshold >= 0 && s.maxLen > 0 && duration >= s.threshold;
      const measured = logged && s.offCpuTracking && duration >= OFFCPU_FLOOR_US;
      const cpu = measured ? duration - s.stealUs : 0;
      const ms = Math.floor(duration / 1000);
      const event = c.fast ? "fast-command" : "command";
      const latency = s.latencyMs > 0 && ms >= s.latencyMs ? { ...s.latency, [event]: { last: clock, latest: ms, max: Math.max(ms, s.latency[event]?.max ?? 0) } } : s.latency;
      const offCpu = measured && s.stealUs >= OFFCPU_FLOOR_US;
      const entry: SlowEntry = { id: s.nextId, time: clock, duration, args: trimArgs(c.argv), client: "10.0.4.7:52114", name: "web", argc: c.argv.length, cpu };
      let text = `${c.argv.slice(0, 4).join(" ")}${c.argv.length > 4 ? " …" : ""} took ${duration.toLocaleString("en-US")} µs. `;
      text += logged ? `Redis writes it down as number ${s.nextId}.` : s.threshold < 0 || !s.maxLen ? "The slow log is off." : `That is less than ${s.threshold.toLocaleString("en-US")} µs, so Redis doesn't write it down.`;
      if (c.blockedMs) text += ` Before that it waited ${c.blockedMs / 1000} s for a job. This doesn't count.`;
      if (offCpu) text += ` The processor worked for other programs in between. Redis also writes a warning into its log file.`;
      return {
        ...s,
        clock,
        nextId: logged ? s.nextId + 1 : s.nextId,
        entries: logged ? [entry, ...s.entries].slice(0, s.maxLen) : s.entries,
        latency,
        stats: { ...s.stats, [name]: { calls: st.calls + 1, usec: st.usec + duration, slow: st.slow + (logged ? 1 : 0), slowSum: st.slowSum + (logged ? duration : 0), slowMax: Math.max(st.slowMax, logged ? duration : 0) } },
        offCpuEvents: s.offCpuEvents + (offCpu ? 1 : 0),
        messages: say(text, logged ? "bad" : "info"),
      };
    }
  }
}

/** The cmdstat_ lines of INFO commandstats, in the 8.8+ format. */
export function commandstats(s: SlowState): string[] {
  return Object.entries(s.stats).map(([n, c]) => {
    const base = `cmdstat_${n}:calls=${c.calls},usec=${c.usec},usec_per_call=${(c.usec / c.calls).toFixed(2)},rejected_calls=0,failed_calls=0`;
    return c.slow ? `${base},slowlog_count=${c.slow},slowlog_time_ms_sum=${(c.slowSum / 1000).toFixed(2)},slowlog_time_ms_max=${(c.slowMax / 1000).toFixed(2)}` : base;
  });
}

/* ---------------------------------------------------------------- hotkeys */

export interface HotParams {
  keys: number;
  /** Zipf exponent: 0 is uniform, 1.2 is very skewed. */
  skew: number;
  commands: number;
  sample: number;
  count: number;
  metric: "CPU" | "NET";
  /** One big hash read with HGETALL now and then. */
  bigKey: boolean;
  seed: number;
}
export interface KeyTotals {
  key: string;
  type: "string" | "hash";
  /** Bytes for a string, fields for a hash. */
  size: number;
  calls: number;
  cpu: number;
  net: number;
}
export interface HotResult {
  truth: KeyTotals[];
  /** What HOTKEYS GET would list: sums over sampled commands only, best first. */
  reported: { key: string; value: number }[];
  allUs: number;
  allNet: number;
  sampledCommands: number;
  /** Keys in the real top `count` that the report missed. */
  missed: string[];
  keysizes: string[];
}
export const DEFAULT_HOT: HotParams = { keys: 200, skew: 1, commands: 20000, sample: 1, count: 5, metric: "CPU", bigKey: true, seed: 3 };
export const BIG_KEY = "catalog:all";

/** Label of a keysizes bin: the power of two at or below n, as INFO prints it. */
export function sizeLabel(n: number): string {
  if (n <= 0) return "0";
  const p = 2 ** Math.floor(Math.log2(n));
  const units: [number, string][] = [[2 ** 30, "G"], [2 ** 20, "M"], [2 ** 10, "K"]];
  for (const [u, l] of units) if (p >= u) return `${p / u}${l}`;
  return String(p);
}
export function keysizesLine(field: string, sizes: number[]): string {
  const bins = new Map<string, number>();
  for (const n of [...sizes].sort((a, b) => a - b)) bins.set(sizeLabel(n), (bins.get(sizeLabel(n)) ?? 0) + 1);
  return `db0_${field}:${[...bins].map(([k, v]) => `${k}=${v}`).join(",")}`;
}

export function runHotkeys(p: HotParams): HotResult {
  const rng = makeRng(p.seed);
  const keys: KeyTotals[] = Array.from({ length: p.keys }, (_, i) => ({ key: `product:${1000 + i}`, type: "string", size: 40 + Math.floor(rng() * 900), calls: 0, cpu: 0, net: 0 }));
  if (p.bigKey) keys.push({ key: BIG_KEY, type: "hash", size: 50000, calls: 0, cpu: 0, net: 0 });
  // Zipf weights over the string keys: the key of rank r is chosen with weight 1 / r^s.
  const w = keys.slice(0, p.keys).map((_, r) => 1 / (r + 1) ** p.skew);
  const total = w.reduce((a, b) => a + b, 0);
  const cum: number[] = [];
  w.reduce((acc, x) => (cum.push((acc + x) / total), acc + x), 0);
  const sampled = new Map<string, number>();
  let allUs = 0;
  let allNet = 0;
  let sampledCommands = 0;
  for (let i = 0; i < p.commands; i++) {
    let k: KeyTotals;
    let cpu: number;
    let net: number;
    if (p.bigKey && rng() < 0.001) {
      k = keys[keys.length - 1];
      cpu = 8000;
      net = 1_600_000;
    } else {
      const u = rng();
      let lo = 0;
      let hi = cum.length - 1;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (cum[m] < u) lo = m + 1;
        else hi = m;
      }
      k = keys[lo];
      cpu = 2;
      net = 30 + k.size;
    }
    k.calls++;
    k.cpu += cpu;
    k.net += net;
    allUs += cpu;
    allNet += net;
    // hotkeyStatsPreCurrentCmd: each command is kept with probability 1/ratio.
    if (p.sample <= 1 || rng() < 1 / p.sample) {
      sampledCommands++;
      sampled.set(k.key, (sampled.get(k.key) ?? 0) + (p.metric === "CPU" ? cpu : net));
    }
  }
  const by = (k: KeyTotals) => (p.metric === "CPU" ? k.cpu : k.net);
  const truth = [...keys].sort((a, b) => by(b) - by(a));
  const reported = [...sampled].map(([key, value]) => ({ key, value })).sort((a, b) => b.value - a.value || a.key.localeCompare(b.key)).slice(0, p.count);
  const missed = truth.slice(0, p.count).filter((t) => by(t) > 0 && !reported.some((r) => r.key === t.key)).map((t) => t.key);
  const keysizes = [keysizesLine("distrib_strings_sizes", keys.filter((k) => k.type === "string").map((k) => k.size))];
  if (p.bigKey) keysizes.push(keysizesLine("distrib_hashes_items", [50000]));
  return { truth, reported, allUs, allNet, sampledCommands, missed, keysizes };
}
