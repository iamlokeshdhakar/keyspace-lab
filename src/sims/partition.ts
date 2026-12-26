/**
 * Failure detection, election and coverage in a cluster, after clusterCron, markNodeAsFailingIfNeeded,
 * clusterHandleSlaveFailover and clusterUpdateState in cluster_legacy.c. One tick is 100 ms.
 * Nodes that can talk to each other share one view of the cluster, so there is one view per side
 * of a partition instead of one per node.
 */
import { makeRng } from "@/engine/util";
import { plural } from "@/lib/words";

const TICK = 100;
type Kind = "info" | "good" | "bad";
export interface PNode {
  id: string;
  shard: number;
  zone: number;
  up: boolean;
  cut: boolean;
  role: "primary" | "replica";
  /** Writes it holds. */
  data: number[];
  lastSync: number;
}
interface Flag {
  since: number;
  mark: "quiet" | "pfail" | "fail";
  failAt: number;
}
export interface View {
  owner: { id: string; epoch: number }[];
  flags: Record<string, Flag>;
  epoch: number;
  ok: boolean;
  why: string;
  minorityAt: number;
  /** When each replica will ask for votes. */
  plans: Record<string, { at: number; rank: number; tooOld: boolean }>;
  refused: number;
}
export interface PParams {
  primaries: number;
  replicas: number;
  /** Replicas in another zone than their primary. */
  spread: boolean;
  /** cluster-node-timeout, in seconds. */
  timeout: number;
  coverage: boolean;
  /** cluster-replica-validity-factor */
  validity: number;
}
export interface PartitionState {
  p: PParams;
  time: number;
  nodes: PNode[];
  /** [the connected side, the side that was cut off or null] */
  views: [View, View | null];
  nextWrite: number;
  acked: number[][];
  log: { at: number; text: string; kind: Kind }[];
}

export const PDEFAULTS: PParams = { primaries: 3, replicas: 1, spread: true, timeout: 5, coverage: true, validity: 10 };
export const letter = (shard: number) => "ABCDEF"[shard];
export const quorum = (primaries: number) => Math.floor(primaries / 2) + 1;

export function initPartition(p: PParams = PDEFAULTS): PartitionState {
  const nodes: PNode[] = [];
  for (let i = 0; i < p.primaries; i++)
    for (let r = 0; r <= p.replicas; r++)
      nodes.push({ id: `${letter(i)}${r || ""}`, shard: i, zone: (i + (p.spread ? r : 0)) % 3, up: true, cut: false, role: r ? "replica" : "primary", data: [], lastSync: 0 });
  const view: View = { owner: Array.from({ length: p.primaries }, (_, i) => ({ id: letter(i), epoch: i + 1 })), flags: {}, epoch: p.primaries, ok: true, why: "Every slot has a running server.", minorityAt: -1e9, plans: {}, refused: 0 };
  return {
    p, time: 0, nodes, views: [view, null], nextWrite: 1, acked: Array.from({ length: p.primaries }, () => []),
    log: [{ at: 0, text: `${p.primaries} primaries with ${p.replicas} replica${p.replicas === 1 ? "" : "s"} each. A majority is ${quorum(p.primaries)}.`, kind: "info" }],
  };
}

export const members = (s: PartitionState, side: number) => s.nodes.filter((n) => n.up && n.cut === (side === 1));
/** Primaries on this side that own slots, which are the only voters. */
export const voters = (s: PartitionState, side: number) => {
  const v = s.views[side];
  return v ? members(s, side).filter((n) => n.role === "primary" && v.owner[n.shard].id === n.id) : [];
};
/** Per shard, the owner with the highest epoch on any side. */
export const finalOwner = (s: PartitionState, shard: number) => {
  const [a, b] = s.views;
  return b && b.owner[shard].epoch > a.owner[shard].epoch ? b.owner[shard].id : a.owner[shard].id;
};
export function missingWrites(s: PartitionState): number {
  return s.acked.reduce((n, list, i) => {
    const has = new Set(s.nodes.find((x) => x.id === finalOwner(s, i))?.data);
    return n + list.filter((w) => !has.has(w)).length;
  }, 0);
}
/** The delay before a replica asks for votes: 500 ms, up to 500 ms at random, and a second per rank. */
export const electionDelay = (rank: number, random: number) => 500 + Math.floor(random * 500) + rank * 1000;
/** The oldest a replica's data may be, in ms, before it stops standing for election. */
export const maxDataAge = (timeoutMs: number, factor: number, pingMs = 10_000) => (factor ? pingMs + timeoutMs * factor : Infinity);

export type PartitionAction =
  | { type: "run"; ms: number }
  | { type: "stop"; id: string }
  | { type: "cut"; id: string }
  | { type: "stopZone"; zone: number }
  | { type: "cutZone"; zone: number }
  | { type: "heal" }
  | { type: "params"; p: Partial<PParams> }
  | { type: "reset" };

export function partitionReducer(s: PartitionState, a: PartitionAction): PartitionState {
  if (a.type === "reset") return initPartition(s.p);
  if (a.type === "params") {
    const p = { ...s.p, ...a.p };
    const rebuild = p.primaries !== s.p.primaries || p.replicas !== s.p.replicas || p.spread !== s.p.spread;
    return rebuild ? initPartition(p) : { ...s, p };
  }
  const st = structuredClone(s);
  const say: Say = (text, kind = "info") => (st.log = [...st.log, { at: st.time, text, kind }].slice(-70));
  if (a.type === "run") {
    for (let t = 0; t < a.ms; t += TICK) tick(st, say);
    return st;
  }
  if (a.type === "stop" || a.type === "stopZone") {
    const list = st.nodes.filter((n) => (a.type === "stop" ? n.id === a.id : n.zone === a.zone));
    const up = !list.some((n) => n.up);
    for (const n of list) n.up = up;
    say(`${list.map((n) => n.id).join(", ")} ${up ? (list.length > 1 ? "run again" : "runs again") : list.length > 1 ? "stop" : "stops"}.`, up ? "good" : "bad");
    return st;
  }
  const list = a.type === "heal" ? st.nodes.filter((n) => n.cut) : st.nodes.filter((n) => (a.type === "cut" ? n.id === a.id : n.zone === a.zone));
  const cut = a.type !== "heal" && list.some((n) => !n.cut);
  for (const n of list) n.cut = cut;
  say(`${list.map((n) => n.id).join(", ")} ${cut ? "can't reach the others any more" : "can reach the others again"}.`, cut ? "bad" : "good");
  meetViews(st, cut ? 1 : 0);
  return st;
}
type Say = (text: string, kind?: Kind) => void;

/** Nodes that change sides bring what they know. On the new side the higher epoch wins, slot by slot. */
function meetViews(st: PartitionState, joined: 0 | 1) {
  st.views[1] ??= structuredClone({ ...st.views[0], plans: {}, refused: 0 });
  const to = st.views[joined] as View;
  const from = st.views[1 - joined] as View;
  to.owner = to.owner.map((o, i) => (from.owner[i].epoch > o.epoch ? { ...from.owner[i] } : o));
  to.epoch = Math.max(to.epoch, from.epoch);
  to.plans = {};
  if (st.nodes.some((n) => n.cut)) return;
  st.views[0].refused += st.views[1].refused;
  st.views[1] = null;
}

function tick(st: PartitionState, say: Say) {
  st.time += TICK;
  const now = st.time;
  const node = (id: string) => st.nodes.find((n) => n.id === id) as PNode;
  for (const side of [0, 1] as const) {
    const v = st.views[side];
    const here = members(st, side);
    if (!v || !here.length) continue;
    const label = side ? "Cut-off side: " : st.views[1] ? "Connected side: " : "";
    const tell: Say = (t, k) => say(label + t, k);
    const reach = (id: string) => here.some((n) => n.id === id);

    // A primary that hears of a newer owner for its slots steps down and copies the new one.
    for (const n of here) {
      const boss = v.owner[n.shard].id;
      if (n.role === "primary" && boss !== n.id && reach(boss)) {
        const has = new Set(node(boss).data);
        const gone = n.data.filter((w) => !has.has(w)).length;
        n.role = "replica";
        tell(`${n.id} hears that ${boss} has its slots now. It becomes a replica${gone ? ` and throws away ${gone} change${gone === 1 ? "" : "s"}` : ""}.`, gone ? "bad" : "good");
      }
    }
    // Replication. Where a primary has two replicas, the first one lags: it copies every four seconds.
    for (const n of here) {
      const boss = v.owner[n.shard].id;
      if (n.role !== "replica" || !reach(boss) || node(boss).role !== "primary") continue;
      n.lastSync = now;
      if (st.p.replicas === 1 || !n.id.endsWith("1") || now % 4000 === 500) n.data = node(boss).data.slice();
    }
    // A client on this side writes once a second to every shard.
    if (now % 1000 === 0)
      v.owner.forEach(({ id }, shard) => {
        if (!v.ok || !reach(id) || node(id).role !== "primary") return void v.refused++;
        node(id).data.push(st.nextWrite);
        st.acked[shard].push(st.nextWrite++);
      });
    detect(st, side, v, tell);
    judgeState(st, side, v, tell);
    elect(st, side, v, tell);
  }
}

function detect(st: PartitionState, side: 0 | 1, v: View, say: Say) {
  const now = st.time;
  const limit = st.p.timeout * 1000;
  const votes = voters(st, side).length;
  const need = quorum(st.p.primaries);
  const back: string[] = [];
  const quiet: string[] = [];
  const failed: string[] = [];
  for (const n of st.nodes) {
    const f = v.flags[n.id];
    if (n.up && n.cut === (side === 1)) {
      // FAIL on a primary that still owns slots is only lifted after twice the timeout.
      if (f && (f.mark !== "fail" || v.owner[n.shard].id !== n.id || now - f.failAt > limit * 2)) {
        delete v.flags[n.id];
        if (f.mark !== "quiet") back.push(n.id);
      }
    } else if (!f) v.flags[n.id] = { since: now, mark: "quiet", failAt: 0 };
    else if (f.mark === "quiet" && now - f.since > limit) {
      f.mark = "pfail";
      quiet.push(n.id);
    } else if (f.mark === "pfail" && votes >= need) {
      Object.assign(f, { mark: "fail", failAt: now });
      failed.push(n.id);
    }
  }
  if (back.length) say(`${back.join(", ")}: can be reached again.`, "good");
  if (quiet.length) say(`${quiet.join(", ")}: no answer for more than ${st.p.timeout} s. That's a suspicion (PFAIL).`, "bad");
  if (failed.length) say(`${failed.join(", ")}: officially down (FAIL). ${votes} of ${st.p.primaries} primaries say so, and ${need} are enough.`, "bad");
}

function judgeState(st: PartitionState, side: 0 | 1, v: View, say: Say) {
  const marked = (id: string) => ["pfail", "fail"].includes(v.flags[id]?.mark ?? "");
  const alive = v.owner.filter((o) => !marked(o.id)).length;
  const open = v.owner.flatMap((o, i) => (v.flags[o.id]?.mark === "fail" ? [letter(i)] : []));
  const need = quorum(st.p.primaries);
  if (alive < need) v.minorityAt = st.time;
  const ok = alive >= need && !(st.p.coverage && open.length);
  v.why =
    alive < need
      ? `Only ${alive} of ${st.p.primaries} primaries can be reached, and a majority is ${need}. So this side answers nothing.`
      : open.length
        ? `The slots of ${open.join(" and ")} have no server. ${st.p.coverage ? "So the whole cluster answers nothing." : "The other slots go on working."}`
        : "Every slot has a server, or one that isn't officially down yet.";
  // A side that was in the minority waits before it serves again, up to 5 seconds.
  if (ok && !v.ok && st.time - v.minorityAt < Math.min(5000, Math.max(500, st.p.timeout * 1000))) return;
  if (ok !== v.ok) say(`Cluster state: ${ok ? "ok" : "fail"}. ${v.why}`, ok ? "good" : "bad");
  v.ok = ok;
}

function elect(st: PartitionState, side: 0 | 1, v: View, say: Say) {
  const now = st.time;
  const limit = st.p.timeout * 1000;
  for (const n of members(st, side)) {
    const owner = v.owner[n.shard];
    if (n.role !== "replica" || v.flags[owner.id]?.mark !== "fail") {
      delete v.plans[n.id];
      continue;
    }
    const plan = v.plans[n.id];
    if (Math.max(0, now - n.lastSync - limit) > maxDataAge(limit, st.p.validity)) {
      if (!plan?.tooOld) say(`${n.id} doesn't ask for votes: its data is too old.`, "bad");
      v.plans[n.id] = { at: Infinity, rank: 0, tooOld: true };
      continue;
    }
    if (!plan || plan.tooOld) {
      const rank = st.nodes.filter((x) => x.shard === n.shard && x.role === "replica" && x.id !== n.id && x.data.length > n.data.length).length;
      const delay = electionDelay(rank, makeRng(now + n.shard * 31 + n.id.length * 7)());
      v.plans[n.id] = { at: now + delay, rank, tooOld: false };
      say(`${n.id} waits ${delay} ms before it asks for votes. It has ${plural(n.data.length, "change")}, and ${rank === 0 ? "no other replica has more" : `${rank} other replica${rank === 1 ? " has" : "s have"} more`}.`);
      continue;
    }
    if (now < plan.at) continue;
    v.epoch++;
    const votes = voters(st, side).length;
    const need = quorum(st.p.primaries);
    if (votes < need) {
      say(`${n.id} asks for votes in round ${v.epoch}. It gets ${votes} and needs ${need}.`, "bad");
      plan.at = now + Math.max(4000, limit * 4);
      continue;
    }
    n.role = "primary";
    v.owner[n.shard] = { id: n.id, epoch: v.epoch };
    delete v.plans[n.id];
    say(`${n.id} wins round ${v.epoch} with ${votes} of ${st.p.primaries} votes. It takes the slots of ${owner.id}.`, "good");
  }
}
