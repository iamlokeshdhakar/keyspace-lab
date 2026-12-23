/**
 * The cluster bus as rounds of one second, after clusterCron, clusterSendPing,
 * clusterProcessGossipSection and markNodeAsFailingIfNeeded in cluster_legacy.c.
 * Every node here is a primary with slots, so every node has a say about failures.
 */
import { makeRng } from "@/engine/util";

/** Header of a PING, PONG or MEET, and one gossip entry (clusterMsg and clusterMsgDataGossip). */
export const HEADER_BYTES = 2256;
export const ENTRY_BYTES = 104;

export type Mark = "unknown" | "ok" | "pfail" | "fail";
interface View {
  mark: Mark;
  /** Round of the last PONG, seen by itself or heard about. */
  pong: number;
  /** Round of a PING that is still unanswered. */
  sent: number | null;
  /** Who reported it unreachable, and when. */
  reports: Record<number, number>;
  /** Learned in this round. */
  fresh: boolean;
}
export interface GossipState {
  n: number;
  round: number;
  /** cluster-node-timeout, in rounds. */
  timeout: number;
  /** Random entries per packet, or null for the rule in the source. */
  entries: number | null;
  up: boolean[];
  /** view[a][b] is what node a thinks of node b. */
  view: View[][];
  packets: number;
  bytes: number;
  seed: number;
  log: { at: number; text: string; kind: "info" | "good" | "bad" }[];
}

const none = (): View => ({ mark: "unknown", pong: 0, sent: null, reports: {}, fresh: false });
export const name = (i: number) => `N${i + 1}`;
/** A tenth of the nodes, at least 3, and never more than there are others to talk about. */
export const gossipWanted = (known: number) => Math.min(Math.max(3, Math.floor(known / 10)), Math.max(0, known - 2));

export function initGossip(o: { n?: number; joined?: boolean; timeout?: number; seed?: number } = {}): GossipState {
  const { n = 6, joined = false, timeout = 10, seed = 1 } = o;
  return {
    n, round: 0, timeout, entries: null, seed, packets: 0, bytes: 0,
    up: Array.from({ length: n }, () => true),
    view: Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => (a === b || joined ? { ...none(), mark: "ok" as const } : none()))),
    log: [{ at: 0, text: joined ? `${n} primaries that all know each other.` : `${n} servers. Each one knows only itself.`, kind: "info" }],
  };
}

export const knownPairs = (s: GossipState) => s.view.reduce((t, row, a) => t + row.filter((v, b) => a !== b && v.mark !== "unknown").length, 0);
export const countMark = (s: GossipState, about: number, mark: Mark) => s.view.filter((row, a) => a !== about && s.up[a] && row[about].mark === mark).length;

export type GossipAction =
  | { type: "meet"; a: number; b: number }
  | { type: "chain" }
  | { type: "round"; times: number }
  | { type: "toggle"; id: number }
  | { type: "timeout"; value: number }
  | { type: "entries"; value: number | null }
  | { type: "reset"; n?: number; joined?: boolean };

export function gossipReducer(s: GossipState, a: GossipAction): GossipState {
  if (a.type === "reset") return { ...initGossip({ n: a.n ?? s.n, joined: a.joined, timeout: s.timeout, seed: s.seed }), entries: s.entries };
  if (a.type === "timeout") return { ...s, timeout: a.value };
  if (a.type === "entries") return { ...s, entries: a.value };
  const st = structuredClone(s);
  const say = (text: string, kind: "info" | "good" | "bad" = "info") => (st.log = [...st.log, { at: st.round, text, kind }].slice(-50));
  const meet = (x: number, y: number) => {
    if (x === y || !st.up[x] || !st.up[y]) return;
    // The handshake: MEET makes the receiver add the sender, and the PONG tells the sender the name.
    for (const [p, q] of [[x, y], [y, x]]) if (st.view[p][q].mark === "unknown") st.view[p][q] = { ...none(), mark: "ok", pong: st.round, fresh: true };
    st.packets += 4;
    st.bytes += 4 * HEADER_BYTES;
  };
  switch (a.type) {
    case "meet":
      meet(a.a, a.b);
      say(a.a === a.b ? "A server can't meet itself." : `CLUSTER MEET: ${name(a.a)} and ${name(a.b)} know each other now. Nobody else has heard of it.`, a.a === a.b ? "bad" : "info");
      return st;
    case "chain":
      for (let i = 0; i + 1 < st.n; i++) meet(i, i + 1);
      say(`${st.n - 1} times CLUSTER MEET, in a chain. Each server knows only its neighbors.`);
      return st;
    case "toggle":
      st.up[a.id] = !st.up[a.id];
      say(`${name(a.id)} ${st.up[a.id] ? "runs again" : "doesn't answer any more"}.`, st.up[a.id] ? "good" : "bad");
      return st;
    case "round":
      for (let i = 0; i < a.times; i++) round(st, say);
      return st;
  }
}

type Say = (text: string, kind?: "info" | "good" | "bad") => void;
function round(st: GossipState, say: Say) {
  st.round++;
  const rng = makeRng(st.seed * 7919 + st.round);
  const before = knownPairs(st);
  const plan: [number, number][] = [];
  for (let a = 0; a < st.n; a++) {
    if (!st.up[a]) continue;
    const known = st.view[a].flatMap((v, b) => (b !== a && v.mark !== "unknown" ? [b] : []));
    const idle = known.filter((b) => st.view[a][b].sent === null);
    const go = new Set(idle.filter((b) => st.view[a][b].fresh || st.round - st.view[a][b].pong > st.timeout / 2));
    // Once a second: look at five random nodes and ping the one heard from longest ago.
    const five = Array.from({ length: 5 }, () => idle[Math.floor(rng() * idle.length)]).filter((b) => b !== undefined);
    if (five.length) go.add(five.reduce((x, y) => (st.view[a][y].pong < st.view[a][x].pong ? y : x)));
    for (const b of go) plan.push([a, b]);
  }
  for (const row of st.view) for (const v of row) v.fresh = false;
  for (const [a, b] of plan) {
    st.view[a][b].sent = st.round;
    send(st, a, b, rng, say);
    if (!st.up[b]) continue;
    send(st, b, a, rng, say);
    Object.assign(st.view[a][b], { sent: null, pong: st.round });
  }
  for (let a = 0; a < st.n; a++)
    for (let b = 0; b < st.n; b++) {
      const v = st.view[a][b];
      if (a === b || !st.up[a] || v.mark === "unknown") continue;
      if (st.up[b] && v.sent !== null) Object.assign(v, { sent: null, pong: st.round });
      if (st.up[b] && v.mark === "pfail") v.mark = "ok";
      if (st.up[b] && v.mark === "fail") {
        // The lab clears FAIL at once. A primary that still owns slots really waits two timeouts.
        v.mark = "ok";
        v.reports = {};
      }
      if (v.mark === "ok" && v.sent !== null && st.round - v.sent > st.timeout) {
        v.mark = "pfail";
        say(`${name(a)} thinks that ${name(b)} is down (PFAIL): no answer for more than ${st.timeout} s.`, "bad");
      }
    }
  const learned = knownPairs(st) - before;
  if (learned) say(learned === 1 ? "1 server heard of another one that it didn't know." : `${learned} times, a server heard of another one that it didn't know.`, "good");
}

/** One packet from a to b with its gossip section, and what b makes of it. */
function send(st: GossipState, a: number, b: number, rng: () => number, say: Say) {
  const mine = st.view[a];
  const others = mine.flatMap((v, x) => (x !== a && x !== b && v.mark !== "unknown" ? [x] : []));
  const healthy = others.filter((x) => mine[x].mark !== "pfail");
  const want = st.entries ?? gossipWanted(others.length + 2);
  const picked: number[] = [];
  while (picked.length < want && healthy.length) picked.push(...healthy.splice(Math.floor(rng() * healthy.length), 1));
  picked.push(...others.filter((x) => mine[x].mark === "pfail"));
  st.packets++;
  st.bytes += HEADER_BYTES + ENTRY_BYTES * picked.length;
  // Gossip from a stranger is ignored. Only a MEET introduces a node.
  if (!st.up[b] || st.view[b][a].mark === "unknown") return;
  for (const x of picked) {
    const v = st.view[b][x];
    const bad = mine[x].mark === "pfail" || mine[x].mark === "fail";
    if (v.mark === "unknown") {
      st.view[b][x] = { ...none(), mark: bad ? mine[x].mark : "ok", pong: mine[x].pong, fresh: true };
      continue;
    }
    if (bad) {
      v.reports[a] = st.round;
      judge(st, b, x, say);
    } else {
      delete v.reports[a];
      if (v.sent === null && !Object.keys(v.reports).length) v.pong = Math.max(v.pong, mine[x].pong);
    }
  }
}

/** markNodeAsFailingIfNeeded: my own PFAIL plus reports from most of the primaries. */
function judge(st: GossipState, me: number, about: number, say: Say) {
  const v = st.view[me][about];
  if (v.mark !== "pfail") return;
  for (const [who, at] of Object.entries(v.reports)) if (st.round - at > st.timeout * 2) delete v.reports[Number(who)];
  const size = st.view[me].filter((x) => x.mark !== "unknown").length;
  const votes = Object.keys(v.reports).length + 1;
  if (votes < Math.floor(size / 2) + 1) return;
  for (let x = 0; x < st.n; x++) if (x !== about && st.up[x] && st.view[me][x].mark !== "unknown" && st.view[x][about].mark !== "unknown") st.view[x][about].mark = "fail";
  say(`${name(me)} counts ${votes} of ${size} primaries that say ${name(about)} is down. Now it's official (FAIL), and ${name(me)} tells everybody at once.`, "bad");
}
