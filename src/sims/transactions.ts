/**
 * Two clients and one balance, one command at a time, and what a crash leaves of a transaction.
 * Follows multi.c (dirty flags) and loadSingleAppendOnlyFile in aof.c.
 */
import { MiniRedis } from "@/engine/redis";
import { encodeCommand, formatReply } from "@/engine/reply";

/* ------------------------------------------------------------- the race */

export type Plan = "naive" | "multi" | "watch" | "ifeq" | "script";
export const PLANS: Record<Plan, { name: string; steps: string[] }> = {
  naive: { name: "GET, then SET", steps: ["GET", "SET"] },
  multi: { name: "MULTI alone", steps: ["GET", "MULTI", "SET", "EXEC"] },
  watch: { name: "WATCH", steps: ["WATCH", "GET", "MULTI", "SET", "EXEC"] },
  ifeq: { name: "SET with IFEQ", steps: ["GET", "SET"] },
  script: { name: "One script", steps: ["EVAL"] },
};
export type Who = "A" | "B";
export interface RaceClient {
  amount: number;
  step: number;
  seen: number | null;
  watching: boolean;
  /** CLIENT_DIRTY_CAS: a watched key was touched. */
  dirty: boolean;
  tries: number;
  result: "working" | "paid" | "refused";
}
export interface RaceState {
  plan: Plan;
  start: number;
  balance: number;
  clients: Record<Who, RaceClient>;
  log: { who: Who; cmd: string; reply: string }[];
}
export type RaceAction = { type: "step"; who: Who } | { type: "setup"; plan?: Plan; a?: number; b?: number } | { type: "reset" };

const fresh = (amount: number): RaceClient => ({ amount, step: 0, seen: null, watching: false, dirty: false, tries: 1, result: "working" });
export const initRace = (plan: Plan = "naive", a = 80, b = 50): RaceState => ({ plan, start: 100, balance: 100, clients: { A: fresh(a), B: fresh(b) }, log: [] });

/** What this client sends next, or null when it has finished. */
export function nextCommand(s: RaceState, who: Who): string | null {
  const c = s.clients[who];
  if (c.result !== "working") return null;
  const step = PLANS[s.plan].steps[c.step];
  const value = (c.seen ?? 0) - c.amount;
  if (step === "SET") return `SET balance ${value}${s.plan === "ifeq" ? ` IFEQ ${c.seen}` : ""}`;
  if (step === "EVAL") return `EVAL "check, then take" 1 balance ${c.amount}`;
  return step === "GET" || step === "WATCH" ? `${step} balance` : step;
}

export function raceReducer(s: RaceState, a: RaceAction): RaceState {
  if (a.type === "reset") return initRace(s.plan, s.clients.A.amount, s.clients.B.amount);
  if (a.type === "setup") return initRace(a.plan ?? s.plan, a.a ?? s.clients.A.amount, a.b ?? s.clients.B.amount);
  const cmd = nextCommand(s, a.who);
  if (cmd === null) return s;
  const other: Who = a.who === "A" ? "B" : "A";
  const step = PLANS[s.plan].steps[s.clients[a.who].step];
  const me = { ...s.clients[a.who] };
  let them = s.clients[other];
  let balance = s.balance;
  let reply = "OK";
  /** Every write marks the clients that watch the key (touchWatchedKey). */
  const write = (v: number) => {
    balance = v;
    if (them.watching) them = { ...them, dirty: true, watching: false };
  };
  const retry = () => Object.assign(me, { ...fresh(me.amount), tries: me.tries + 1 });
  me.step++;
  if (step === "WATCH") me.watching = true;
  else if (step === "GET") {
    me.seen = s.balance;
    reply = `"${s.balance}"`;
    // The check happens in the application, with the value it just read.
    if (s.balance < me.amount) Object.assign(me, { result: "refused", watching: false, dirty: false });
  } else if (step === "SET" && s.plan === "naive") {
    write((me.seen as number) - me.amount);
    me.result = "paid";
  } else if (step === "SET" && s.plan === "ifeq") {
    if (s.balance === me.seen) {
      write((me.seen as number) - me.amount);
      me.result = "paid";
    } else {
      reply = "(nil)";
      retry();
    }
  } else if (step === "SET") reply = "QUEUED";
  else if (step === "EXEC") {
    if (me.dirty) {
      reply = "(nil)";
      retry();
    } else {
      me.watching = false;
      write((me.seen as number) - me.amount);
      reply = "1) OK";
      me.result = "paid";
    }
  } else if (step === "EVAL") {
    const ok = s.balance >= me.amount;
    if (ok) write(s.balance - me.amount);
    me.result = ok ? "paid" : "refused";
    reply = `(integer) ${ok ? 1 : 0}`;
  }
  const clients = { [a.who]: me, [other]: them } as Record<Who, RaceClient>;
  return { ...s, balance, clients, log: [...s.log, { who: a.who, cmd, reply }] };
}

/** Money handed out, and whether the balance agrees with it. */
export function audit(s: RaceState): { paid: number; missing: number; done: boolean } {
  const cs = Object.values(s.clients);
  const paid = cs.filter((c) => c.result === "paid").reduce((n, c) => n + c.amount, 0);
  return { paid, missing: paid + s.balance - s.start, done: cs.every((c) => c.result !== "working") };
}

/* ---------------------------------------------------------- guarantees */

export type Problem = "none" | "type" | "arity";
export interface TxRun {
  lines: { cmd: string; reply: string; bad: boolean }[];
  alice: string | null;
  bob: string | null;
  /** The bytes of the append-only file, including the setup. */
  file: string;
}
const START = 100;

/** Moves 30 from alice to bob in a transaction, on the simulated server. */
export function runTransfer(problem: Problem): TxRun {
  const r = new MiniRedis({ now: () => 0 });
  const setup = [["SET", "alice", String(START)], problem === "type" ? ["RPUSH", "bob", String(START)] : ["SET", "bob", String(START)]];
  for (const c of setup) r.call(c);
  const second = problem === "arity" ? ["INCRBY", "bob"] : ["INCRBY", "bob", "30"];
  const body = [["DECRBY", "alice", "30"], second];
  const lines = [["MULTI"], ...body, ["EXEC"]].map((c) => {
    const { reply } = r.call(c);
    const bad = reply.t === "error" || (reply.t === "array" && reply.v.some((x) => x.t === "error"));
    return { cmd: c.join(" "), reply: formatReply(reply), bad, ok: reply.t === "array" ? reply.v.map((x) => x.t !== "error") : [] };
  });
  // Only commands that changed something reach the log, and more than one is wrapped (propagatePendingCommands).
  const done = body.filter((_, i) => lines[3].ok[i]);
  const logged = done.length > 1 ? [["MULTI"], ...done, ["EXEC"]] : done;
  const show = (k: string) => {
    const v = r.lookup(k, "peek")?.value;
    return v?.type === "string" ? v.s : v ? "a list" : null;
  };
  return {
    lines: lines.map(({ cmd, reply, bad }) => ({ cmd, reply, bad })),
    alice: show("alice"),
    bob: show("bob"),
    file: [["SELECT", "0"], ...setup, ...logged].map(encodeCommand).join(""),
  };
}

export interface Loaded {
  data: Record<string, string>;
  /** The file after loading: a broken tail is cut off when aof-load-truncated is on. */
  file: string;
  started: boolean;
  /** A transaction without its EXEC was dropped. */
  reverted: boolean;
}

/**
 * Loads an append-only file the way loadSingleAppendOnlyFile does. Two endings differ:
 * a file that stops between commands inside MULTI is cut back to before the MULTI, and one that
 * stops within a command is cut after the last whole command, even when that sits inside MULTI.
 */
export function loadAof(file: string, truncated = true): Loaded {
  const r = new MiniRedis({ now: () => 0 });
  let at = 0;
  let valid = 0;
  let beforeMulti = 0;
  let queue: string[][] | null = null;
  let short = false;
  /** One line ending in \r\n, or null at the end of the file. */
  const line = (): string | null => {
    const e = file.indexOf("\r\n", at);
    if (e === -1) return null;
    const l = file.slice(at, e);
    at = e + 2;
    return l;
  };
  while (at < file.length) {
    const head = line();
    const argv: string[] = [];
    for (let i = 0; head !== null && i < Number(head.slice(1)); i++) {
      const len = line();
      if (len === null) break;
      const n = Number(len.slice(1));
      if (at + n + 2 > file.length) break;
      argv.push(file.slice(at, at + n));
      at += n + 2;
    }
    if (head === null || argv.length < Number(head.slice(1))) {
      short = true;
      break;
    }
    const name = argv[0].toUpperCase();
    if (name === "MULTI") {
      beforeMulti = valid;
      queue = [];
    } else if (name === "EXEC") {
      queue?.forEach((c) => r.call(c));
      queue = null;
    } else if (queue) queue.push(argv);
    else r.call(argv);
    valid = at;
  }
  if (!short && queue) {
    valid = beforeMulti;
    short = true;
  }
  const data: Record<string, string> = {};
  for (const [k, kv] of r.db) data[k] = kv.value.type === "string" ? kv.value.s : "a list";
  return { data, file: short ? file.slice(0, valid) : file, started: truncated || !short, reverted: queue !== null };
}
/** Which commands a file holds, whole ones first and then what is left of a broken one. */
export function aofCommands(file: string): { text: string; whole: boolean; from: number }[] {
  const out: { text: string; whole: boolean; from: number }[] = [];
  let at = 0;
  while (at < file.length) {
    const next = file.slice(at + 1).search(/\*\d+\r\n\$/);
    const end = next === -1 ? file.length : at + 1 + next;
    const raw = file.slice(at, end);
    const words = raw.split("\r\n").filter((_, i) => i > 0 && i % 2 === 0);
    const want = Number(/^\*(\d+)\r\n/.exec(raw)?.[1] ?? NaN);
    const whole = words.length === want && words.every((w) => w !== "") && raw.endsWith("\r\n");
    out.push({ text: whole ? words.slice(0, want).join(" ") : `${words.filter(Boolean).join(" ") || "..."} (cut)`, whole, from: at });
    at = end;
  }
  return out;
}

export interface GuaranteeState {
  problem: Problem;
  run: TxRun | null;
  file: string;
  data: Record<string, string>;
  up: boolean;
  allow: boolean;
  log: { text: string; kind: "info" | "good" | "bad" }[];
}
export type GuaranteeAction = { type: "run"; problem: Problem } | { type: "crash"; lost: number } | { type: "restart" } | { type: "write" } | { type: "allow"; on: boolean } | { type: "reset" };
export const initGuarantee = (): GuaranteeState => ({ problem: "none", run: null, file: "", data: {}, up: true, allow: true, log: [] });

export function guaranteeReducer(s: GuaranteeState, a: GuaranteeAction): GuaranteeState {
  const say = (text: string, kind: "info" | "good" | "bad" = "info") => [...s.log, { text, kind }];
  switch (a.type) {
    case "reset":
      return initGuarantee();
    case "allow":
      return { ...s, allow: a.on };
    case "run": {
      const run = runTransfer(a.problem);
      return { ...initGuarantee(), allow: s.allow, problem: a.problem, run, file: run.file, data: { alice: run.alice ?? "", bob: run.bob ?? "" }, log: [{ text: "The transaction ran, and Redis wrote it into the log.", kind: "info" }] };
    }
    case "crash": {
      if (!s.up || !s.run) return s;
      const file = s.file.slice(0, s.file.length - a.lost);
      return { ...s, up: false, file, data: {}, log: say(`The power is off. ${a.lost ? `The last ${a.lost} bytes never reached the disk.` : "The whole log is on the disk."}`, "bad") };
    }
    case "restart": {
      if (s.up) return s;
      const l = loadAof(s.file, s.allow);
      if (!l.started) return { ...s, log: say("The end of the log is damaged. With aof-load-truncated no, the server doesn't start until you repair the file.", "bad") };
      const cut = s.file.length - l.file.length;
      const left = aofCommands(l.file);
      const open = left.map((c) => c.text).lastIndexOf("MULTI") > left.map((c) => c.text).lastIndexOf("EXEC");
      const text = `${l.reverted ? "Started again. The transaction has no EXEC, so Redis leaves out all of it." : "Started again. Redis has run every whole command of the log."}${cut ? ` It cuts off the damaged end, ${cut} bytes.` : ""}${open ? " But the log still ends inside a MULTI." : ""}`;
      return { ...s, up: true, file: l.file, data: l.data, log: say(text, open ? "bad" : "good") };
    }
    case "write":
      if (!s.up || !s.run) return s;
      return { ...s, data: { ...s.data, later: "1" }, file: s.file + encodeCommand(["SET", "later", "1"]), log: say("SET later 1 gets the answer OK. It is in the log, too.") };
  }
}
