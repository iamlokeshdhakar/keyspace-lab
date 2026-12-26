/**
 * One slot moving from node A to node B under load, twice at once: key by key, after getNodeByQuery
 * in cluster.c and clusterManagerMoveSlot in redis-cli.c, and atomically, after cluster_asm.c.
 * Both lanes get exactly the same commands. A step is a small unit of time, not a measurement.
 */
import { makeRng } from "@/engine/util";
import { plural } from "@/lib/words";

export const KEYS = Array.from({ length: 12 }, (_, i) => `{m}:${i + 1}`);
type Store = Record<string, number>;
export interface Counts {
  direct: number;
  ask: number;
  moved: number;
  tryagain: number;
  waited: number;
  longestWait: number;
}
interface Lane {
  a: Store;
  b: Store;
  /** Where the client's slot table points. */
  client: "A" | "B";
  counts: Counts;
}
export interface KeyLane extends Lane {
  phase: "idle" | "open" | "stuck" | "done";
}
export interface AtomicLane extends Lane {
  phase: "idle" | "snapshot" | "incremental" | "handoff" | "failed" | "done";
  /** Keys of the snapshot that still have to travel, as they were at the fork. */
  snapshot: [string, number][];
  /** Writes made since the fork that B has not applied yet. */
  stream: [string, number][];
  /** Writes held back while A pauses. */
  waiting: { key: string; v: number; since: number }[];
  since: number;
  retries: number;
}
export interface MoveState {
  step: number;
  /** Commands per step. */
  rate: number;
  /** Percent of commands that write. */
  writes: number;
  /** cluster-slot-migration-handoff-max-lag-bytes, counted in writes. */
  maxLag: number;
  link: boolean;
  version: number;
  key: KeyLane;
  atomic: AtomicLane;
  log: { at: number; text: string; kind: "info" | "good" | "bad" }[];
}
/** What B can apply per step, and how long A waits for it to catch up before giving up. */
export const DRAIN = 3;
export const DRAIN_TIMEOUT = 40;
const RETRY_EVERY = 10;

const counts = (): Counts => ({ direct: 0, ask: 0, moved: 0, tryagain: 0, waited: 0, longestWait: 0 });
const full = (): Store => Object.fromEntries(KEYS.map((k) => [k, 0]));
export function initMove(): MoveState {
  return {
    step: 0, rate: 2, writes: 40, maxLag: 1, link: true, version: 0,
    key: { phase: "idle", a: full(), b: {}, client: "A", counts: counts() },
    atomic: { phase: "idle", a: full(), b: {}, client: "A", counts: counts(), snapshot: [], stream: [], waiting: [], since: 0, retries: 0 },
    log: [{ at: 0, text: "Server A has the slot and its 12 keys. Both sides will get the same commands.", kind: "info" }],
  };
}

export type MoveAction = { type: "start" } | { type: "step"; times: number } | { type: "link" } | { type: "fix" } | { type: "set"; p: Partial<Pick<MoveState, "rate" | "writes" | "maxLag">> } | { type: "reset" };

export function moveReducer(s: MoveState, a: MoveAction): MoveState {
  if (a.type === "reset") return { ...initMove(), rate: s.rate, writes: s.writes, maxLag: s.maxLag };
  if (a.type === "set") return { ...s, ...a.p };
  const st = structuredClone(s);
  const say = (text: string, kind: "info" | "good" | "bad" = "info") => (st.log = [...st.log, { at: st.step, text, kind }].slice(-50));
  switch (a.type) {
    case "start":
      if (st.key.phase !== "idle") return s;
      st.key.phase = "open";
      say("Key by key: A marks the slot as MIGRATING, and B marks it as IMPORTING.");
      fork(st, say);
      return st;
    case "link":
      st.link = !st.link;
      if (st.link) say("A and B can talk again.", "good");
      else {
        say("The connection between A and B breaks. The clients still reach both.", "bad");
        if (st.key.phase === "open") {
          st.key.phase = "stuck";
          say(`Key by key: it stops with ${Object.keys(st.key.b).length} keys on B and ${Object.keys(st.key.a).length} on A. The slot stays half moved.`, "bad");
        }
        fail(st, "the connection broke", say);
      }
      return st;
    case "fix":
      if (st.key.phase === "stuck" && st.link) {
        st.key.phase = "open";
        say("Key by key: redis-cli --cluster fix finds the half-moved slot and goes on.");
      }
      return st;
    case "step":
      for (let i = 0; i < a.times; i++) step(st, say);
      return st;
  }
}
type Say = (text: string, kind?: "info" | "good" | "bad") => void;

function fork(st: MoveState, say: Say) {
  const m = st.atomic;
  Object.assign(m, { phase: "snapshot", snapshot: Object.entries(m.a), stream: [], b: {}, since: st.step });
  say(`In one go${m.retries ? `, try ${m.retries + 1}` : ""}: A makes a copy of itself, and this copy sends the slot as it is now. New changes go to B on a second connection.`);
}
function fail(st: MoveState, why: string, say: Say) {
  const m = st.atomic;
  if (!["snapshot", "incremental", "handoff"].includes(m.phase)) return;
  m.phase = "failed";
  m.since = st.step;
  const n = Object.keys(m.b).length;
  Object.assign(m, { b: {}, snapshot: [], stream: [] });
  for (const w of m.waiting) release(st, w, "A");
  m.waiting = [];
  say(`In one go: failed, because ${why}. B throws away the ${plural(n, "key")} that it had. A is still the owner.`, "bad");
}
/** Runs a held write once the pause ends. */
function release(st: MoveState, w: { key: string; v: number; since: number }, at: "A" | "B") {
  const m = st.atomic;
  (at === "A" ? m.a : m.b)[w.key] = w.v;
  m.counts.waited++;
  m.counts.longestWait = Math.max(m.counts.longestWait, st.step - w.since + 1);
  if (at === "B") {
    if (m.client === "A") m.counts.moved++;
    m.client = "B";
  } else m.counts.direct++;
}

function step(st: MoveState, say: Say) {
  st.step++;
  const rng = makeRng(st.step);
  const pick = () => KEYS[Math.floor(rng() * KEYS.length)];
  for (let i = 0; i < st.rate; i++) {
    const write = rng() * 100 < st.writes;
    const keys = write || rng() < 0.6 ? [pick()] : [pick(), pick()];
    if (write) st.version++;
    serveKeyLane(st, keys, write);
    serveAtomic(st, keys, write);
  }

  const k = st.key;
  if (k.phase === "open") {
    const next = KEYS.find((x) => x in k.a);
    if (next) {
      k.b[next] = k.a[next];
      delete k.a[next];
    } else {
      k.phase = "done";
      say("Key by key: A has no more keys of this slot. CLUSTER SETSLOT gives the slot to B.", "good");
    }
  }

  const m = st.atomic;
  switch (m.phase) {
    case "snapshot": {
      const next = m.snapshot.shift();
      if (next) m.b[next[0]] = next[1];
      if (!m.snapshot.length) {
        m.phase = "incremental";
        m.since = st.step;
        say(`In one go: B has the snapshot. ${m.stream.length} newer change${m.stream.length === 1 ? " is" : "s are"} waiting there.`);
      }
      break;
    }
    case "incremental":
    case "handoff":
      for (const [key, v] of m.stream.splice(0, DRAIN)) m.b[key] = v;
      if (m.phase === "handoff" && !m.stream.length) {
        Object.assign(m, { phase: "done", a: {} });
        for (const w of m.waiting) release(st, w, "B");
        m.waiting = [];
        say("In one go: B has everything. It takes the slot and tells the cluster. A deletes its copy in the background.", "good");
      } else if (m.phase === "incremental" && m.stream.length <= st.maxLag) {
        m.phase = "handoff";
        say(`In one go: B is only ${m.stream.length} change${m.stream.length === 1 ? "" : "s"} behind. A lets all changes wait until B has the rest.`);
      } else if (m.phase === "incremental" && st.step - m.since > DRAIN_TIMEOUT) fail(st, "B never caught up with the new changes", say);
      break;
    case "failed":
      if (st.link && st.step - m.since >= RETRY_EVERY) {
        m.retries++;
        fork(st, say);
      }
  }
}

function serveKeyLane(st: MoveState, keys: string[], write: boolean) {
  const k = st.key;
  if (k.phase === "done") {
    if (k.client === "A") k.counts.moved++;
    else k.counts.direct++;
    k.client = "B";
  } else {
    const gone = keys.filter((x) => !(x in k.a)).length;
    if (gone && gone < keys.length) return void k.counts.tryagain++;
    k.counts[gone ? "ask" : "direct"]++;
  }
  if (write) (keys[0] in k.a ? k.a : k.b)[keys[0]] = st.version;
}
function serveAtomic(st: MoveState, keys: string[], write: boolean) {
  const m = st.atomic;
  if (m.phase === "handoff" && write) return void m.waiting.push({ key: keys[0], v: st.version, since: st.step });
  const store = m.phase === "done" ? m.b : m.a;
  if (m.phase === "done" && m.client === "A") {
    m.counts.moved++;
    m.client = "B";
  } else m.counts.direct++;
  if (!write) return;
  store[keys[0]] = st.version;
  if (m.phase === "snapshot" || m.phase === "incremental") m.stream.push([keys[0], st.version]);
}

/** What a client would read for every key, wherever it lives now. */
export const contents = (l: Lane & { phase: string }): Store => (l.phase === "done" ? l.b : "stream" in l ? l.a : { ...l.a, ...l.b });
