/**
 * Sentinel, after the timer in sentinel.c: sentinelCheckSubjectivelyDown, sentinelCheckObjectivelyDown,
 * sentinelVoteLeader, sentinelGetLeader and sentinelSelectSlave. One tick is 100 ms, about how often
 * the real timer runs, and every message between Sentinels takes one tick.
 */
import { makeRng } from "@/engine/util";

export const TICK = 100;
type Kind = "info" | "good" | "bad";
export interface Redis {
  id: string;
  up: boolean;
  role: "primary" | "replica";
  /** The primary it follows. */
  of: string | null;
  priority: number;
  /** Writes it holds, oldest first. The length stands in for the replication offset. */
  data: number[];
  /** When each replica last confirmed its offset, by id. */
  acks: Record<string, number>;
  /** Since when a Sentinel has seen it claim a role the configuration doesn't give it. */
  wrongSince: number | null;
}
interface Peer {
  down: boolean;
  leader: string | null;
  leaderEpoch: number;
  repliedAt: number;
  waiting: boolean;
}
export interface Sentinel {
  id: string;
  up: boolean;
  /** The first ping that got no answer, or null when all were answered. */
  pendingSince: number | null;
  sdown: boolean;
  odown: boolean;
  epoch: number;
  vote: { epoch: number; to: string } | null;
  blockedUntil: number;
  run: { epoch: number; since: number; stage: "vote" | "promote" | "reconfigure"; chosen: string | null } | null;
  peers: Record<string, Peer>;
  config: { primary: string; epoch: number };
}
interface Msg {
  at: number;
  from: string;
  to: string;
  epoch: number;
  /** Asks for a vote when true, otherwise only "do you see it down?". */
  vote: boolean;
  about: string;
  reply?: { down: boolean; leader: string | null; leaderEpoch: number };
}
export interface Params {
  sentinels: 3 | 5;
  quorum: number;
  /** down-after-milliseconds, in seconds. */
  downAfter: number;
  /** min-replicas-to-write 1 when true. */
  minReplicas: boolean;
  /** min-replicas-max-lag, in seconds. */
  maxLag: number;
}
export interface SentinelState {
  p: Params;
  time: number;
  redis: Redis[];
  sentinels: Sentinel[];
  /** Boxes on the far side of the partition. */
  cut: boolean[];
  msgs: Msg[];
  /** Two clients: one sits beside box 1, the other on the majority's side. */
  clients: { name: string; box: number; to: string; refused: number; last: string }[];
  nextWrite: number;
  acked: number[];
  log: { at: number; text: string; kind: Kind }[];
}

/** The lab's failover-timeout. The real default is 180 s. */
export const FAILOVER_TIMEOUT = 10_000;
/** sentinel_publish_period * 4: how long a wrong role is tolerated before +convert-to-slave. */
const ROLE_GRACE = 8_000;

export const DEFAULTS: Params = { sentinels: 3, quorum: 2, downAfter: 5, minReplicas: false, maxLag: 10 };

export function initSentinel(p: Params = DEFAULTS): SentinelState {
  const ids = Array.from({ length: p.sentinels }, (_, i) => `S${i + 1}`);
  const redis = (id: string, i: number): Redis => ({ id, up: true, role: i ? "replica" : "primary", of: i ? "R1" : null, priority: 100, data: [], acks: i ? {} : { R2: 0, R3: 0 }, wrongSince: null });
  return {
    p,
    time: 0,
    redis: ["R1", "R2", "R3"].map(redis),
    sentinels: ids.map((id) => ({
      id, up: true, pendingSince: null, sdown: false, odown: false, epoch: 0, vote: null, blockedUntil: 0, run: null, config: { primary: "R1", epoch: 0 },
      peers: Object.fromEntries(ids.filter((x) => x !== id).map((x) => [x, { down: false, leader: null, leaderEpoch: -1, repliedAt: -1e9, waiting: false }])),
    })),
    cut: Array.from({ length: p.sentinels }, () => false),
    msgs: [],
    clients: [
      { name: "The program next to computer 1", box: 0, to: "R1", refused: 0, last: "" },
      { name: "The program next to the others", box: 1, to: "R1", refused: 0, last: "" },
    ],
    nextWrite: 1,
    acked: [],
    log: [{ at: 0, text: `R1 is the primary. ${p.sentinels} Sentinels watch it.`, kind: "info" }],
  };
}

const boxOf = (id: string) => Number(id.slice(1)) - 1;
export const majority = (s: SentinelState) => Math.floor(s.p.sentinels / 2) + 1;
/** Votes a Sentinel needs: a majority of all known Sentinels, and never fewer than the quorum. */
export const votesNeeded = (s: SentinelState) => Math.max(majority(s), s.p.quorum);
export const isCut = (s: SentinelState) => s.cut.some(Boolean);
/** The configuration with the highest epoch that any Sentinel holds. */
export const official = (s: SentinelState) => s.sentinels.reduce((a, b) => (b.config.epoch > a.epoch ? b.config : a), s.sentinels[0].config);
/** Acknowledged writes that the official primary doesn't have. */
export function lostWrites(s: SentinelState): number[] {
  const has = new Set(s.redis.find((r) => r.id === official(s).primary)?.data);
  return s.acked.filter((w) => !has.has(w));
}
/** Votes this Sentinel can count for itself in its current epoch. */
export const votesFor = (x: Sentinel) => (x.run ? (x.vote?.epoch === x.run.epoch && x.vote.to === x.id ? 1 : 0) + Object.values(x.peers).filter((q) => q.leader === x.id && q.leaderEpoch === x.run?.epoch).length : 0);

/** sentinelSelectSlave: usable replicas only, then priority, offset and run ID. */
export function pickReplica(list: { id: string; priority: number; offset: number; usable: boolean }[]): string | null {
  const ok = list.filter((r) => r.usable && r.priority !== 0);
  ok.sort((a, b) => a.priority - b.priority || b.offset - a.offset || (a.id < b.id ? -1 : 1));
  return ok[0]?.id ?? null;
}

export type SentinelAction =
  | { type: "run"; ms: number }
  | { type: "kill"; id: string }
  | { type: "start"; id: string }
  | { type: "cut"; box: number }
  | { type: "heal" }
  | { type: "priority"; id: string; value: number }
  | { type: "params"; p: Partial<Params> }
  | { type: "reset" };

export function sentinelReducer(s: SentinelState, a: SentinelAction): SentinelState {
  if (a.type === "reset") return initSentinel(s.p);
  if (a.type === "params") {
    const p = { ...s.p, ...a.p };
    const fresh = p.sentinels !== s.p.sentinels;
    p.quorum = Math.min(p.quorum, p.sentinels);
    return fresh ? initSentinel(p) : { ...s, p };
  }
  const st: SentinelState = structuredClone(s);
  const say = (text: string, kind: Kind = "info") => (st.log = [...st.log, { at: st.time, text, kind }].slice(-60));
  switch (a.type) {
    case "kill":
    case "start": {
      const node = st.redis.find((r) => r.id === a.id) ?? st.sentinels.find((x) => x.id === a.id);
      if (node) node.up = a.type === "start";
      say(a.type === "kill" ? `${a.id} stopped.` : `${a.id} runs again${a.id[0] === "R" ? ", with the data that it had" : ""}.`, a.type === "kill" ? "bad" : "info");
      return st;
    }
    case "cut":
      st.cut[a.box] = !st.cut[a.box];
      say(st.cut[a.box] ? `Computer ${a.box + 1} is cut off from the others.` : `Computer ${a.box + 1} is connected again.`, st.cut[a.box] ? "bad" : "good");
      return st;
    case "heal":
      st.cut = st.cut.map(() => false);
      say("The network works again.", "good");
      return st;
    case "priority":
      for (const r of st.redis) if (r.id === a.id) r.priority = a.value;
      return st;
    case "run":
      for (let t = 0; t < a.ms; t += TICK) tick(st, say);
      return st;
  }
}

/** Advances a private copy by 100 ms. */
function tick(st: SentinelState, say: (text: string, kind?: Kind) => void) {
  st.time += TICK;
  const now = st.time;
  const rng = makeRng(now);
  const linked = (x: string, y: string) => st.cut[boxOf(x)] === st.cut[boxOf(y)];
  const node = (id: string) => st.redis.find((r) => r.id === id) as Redis;
  const sees = (x: Sentinel, id: string) => node(id).up && linked(x.id, id);

  // Replication: R2 copies on every tick, R3 only every half second, so their offsets differ.
  for (const r of st.redis) {
    if (r.role !== "replica" || !r.of || !r.up) continue;
    const m = node(r.of);
    if (!m.up || !linked(r.id, m.id) || m.role !== "primary") continue;
    if (r.id !== "R3" || now % 500 === 0) r.data = m.data.slice();
    m.acks[r.id] = now;
  }

  // Each client sends one write per second.
  if (now % 1000 === 0)
    for (const c of st.clients) {
      // On losing the connection, or reaching a replica, a client asks a Sentinel it can reach.
      const reach = (id: string) => node(id).up && st.cut[c.box] === st.cut[boxOf(id)];
      if (!reach(c.to) || node(c.to).role !== "primary") {
        const guide = st.sentinels.find((x) => x.up && st.cut[boxOf(x.id)] === st.cut[c.box]);
        if (guide) c.to = guide.config.primary;
      }
      const m = node(c.to);
      if (!reach(c.to) || m.role !== "primary") {
        c.refused++;
        c.last = `${c.to} is no primary, or doesn't answer`;
      } else if (st.p.minReplicas && !Object.entries(m.acks).some(([, at]) => now - at <= st.p.maxLag * 1000)) {
        c.refused++;
        c.last = `${c.to} answers NOREPLICAS`;
      } else {
        m.data.push(st.nextWrite);
        st.acked.push(st.nextWrite++);
        c.last = `${c.to} answers OK`;
      }
    }

  // Deliver what was sent on the previous tick.
  const due = st.msgs.filter((m) => m.at <= now);
  st.msgs = st.msgs.filter((m) => m.at > now);
  for (const m of due) {
    const to = st.sentinels.find((x) => x.id === m.to) as Sentinel;
    if (!to.up || !linked(m.from, m.to)) continue;
    const peer = to.peers[m.from];
    if (m.reply) {
      peer.waiting = false;
      peer.repliedAt = now;
      peer.down = m.reply.down && m.about === to.config.primary;
      if (m.reply.leader) [peer.leader, peer.leaderEpoch] = [m.reply.leader, m.reply.leaderEpoch];
    } else {
      if (m.vote) castVote(st, to, m.from, m.epoch, say);
      const v = m.vote ? to.vote : null;
      st.msgs.push({ ...m, at: now + TICK, from: m.to, to: m.from, reply: { down: to.sdown && to.config.primary === m.about, leader: v?.to ?? null, leaderEpoch: v?.epoch ?? -1 } });
    }
  }

  for (const x of st.sentinels) {
    if (!x.up) continue;
    const target = x.config.primary;
    // PING once a second. Each Sentinel started at its own moment, so they notice at different times.
    if ((now + boxOf(x.id) * 300) % 1000 === 0 || x.pendingSince !== null) {
      if (sees(x, target)) x.pendingSince = null;
      else x.pendingSince ??= now;
    }
    const sdown = x.pendingSince !== null && now - x.pendingSince > st.p.downAfter * 1000;
    if (sdown !== x.sdown) say(sdown ? `${x.id}: +sdown. I think ${target} is down.` : `${x.id}: -sdown. ${target} answers again.`, sdown ? "bad" : "good");
    x.sdown = sdown;
    for (const q of Object.values(x.peers)) if (now - q.repliedAt > 5000) [q.down, q.leader] = [false, null];
    const agree = 1 + Object.values(x.peers).filter((q) => q.down).length;
    const odown = sdown && agree >= st.p.quorum;
    if (odown && !x.odown) say(`${x.id}: +odown. ${agree} of us think that ${target} is down, and the quorum is ${st.p.quorum}.`, "bad");
    x.odown = odown;

    let forced = false;
    if (odown && !x.run && now >= x.blockedUntil) {
      x.epoch++;
      x.run = { epoch: x.epoch, since: now + Math.floor(rng() * 1000), stage: "vote", chosen: null };
      x.blockedUntil = x.run.since + FAILOVER_TIMEOUT * 2;
      say(`${x.id}: +try-failover. It asks the others for their vote in round ${x.epoch}.`);
      castVote(st, x, x.id, x.epoch, say);
      forced = true;
    }
    if (x.run) failoverStep(st, x, say);
    if (x.sdown || forced)
      for (const [id, q] of Object.entries(x.peers)) {
        if (!linked(x.id, id) || !(st.sentinels.find((y) => y.id === id) as Sentinel).up) q.waiting = false;
        else if (!q.waiting && (forced || now - q.repliedAt >= 1000)) {
          q.waiting = true;
          st.msgs.push({ at: now + TICK, from: x.id, to: id, epoch: x.epoch, vote: x.run !== null, about: target });
        } else if (forced) st.msgs.push({ at: now + TICK, from: x.id, to: id, epoch: x.epoch, vote: true, about: target });
      }
  }

  if (now % 2000 === 0) hello(st, say);
}

/** sentinelVoteLeader: one vote per epoch, first come, first served. */
function castVote(st: SentinelState, x: Sentinel, to: string, epoch: number, say: (t: string, k?: Kind) => void) {
  if (epoch > x.epoch) x.epoch = epoch;
  if ((x.vote?.epoch ?? -1) >= epoch || x.epoch > epoch) return;
  x.vote = { epoch, to };
  if (to !== x.id) x.blockedUntil = st.time + FAILOVER_TIMEOUT * 2;
  say(`${x.id} votes for ${to} in round ${epoch}.`);
}

function failoverStep(st: SentinelState, x: Sentinel, say: (t: string, k?: Kind) => void) {
  const run = x.run as NonNullable<Sentinel["run"]>;
  const linked = (id: string) => st.cut[boxOf(id)] === st.cut[boxOf(x.id)];
  if (run.stage === "vote") {
    const got = votesFor(x);
    if (got < votesNeeded(st)) {
      // The attempt ends after the smaller of 10 s and failover-timeout.
      if (st.time - run.since > Math.min(10_000, FAILOVER_TIMEOUT)) {
        say(`${x.id}: -failover-abort-not-elected. It got ${got} of the ${votesNeeded(st)} votes that it needs. It tries again later.`, "bad");
        x.run = null;
      }
      return;
    }
    say(`${x.id}: +elected-leader with ${got} of ${st.p.sentinels} votes.`, "good");
    run.chosen = pickReplica(st.redis.filter((r) => r.id !== x.config.primary).map((r) => ({ id: r.id, priority: r.priority, offset: r.data.length, usable: r.up && linked(r.id) })));
    if (!run.chosen) {
      say(`${x.id}: -failover-abort-no-good-slave. No replica can take over.`, "bad");
      x.run = null;
      return;
    }
    say(`${x.id}: +selected-slave. It chooses ${run.chosen} and sends it REPLICAOF NO ONE.`);
    run.stage = "promote";
    run.since = st.time;
    return;
  }
  const chosen = st.redis.find((r) => r.id === run.chosen) as Redis;
  if (run.stage === "promote") {
    if (!chosen.up || !linked(chosen.id)) {
      if (st.time - run.since > FAILOVER_TIMEOUT) {
        say(`${x.id}: -failover-abort-slave-timeout. The replica didn't become a primary in time.`, "bad");
        x.run = null;
      }
      return;
    }
    Object.assign(chosen, { role: "primary", of: null, acks: {}, wrongSince: null });
    // The leader sees the new role in the next INFO, sent once a second during a failover.
    if (st.time - run.since < 1000) return;
    const old = x.config.primary;
    x.config = { primary: chosen.id, epoch: run.epoch };
    say(`${x.id}: ${chosen.id} is the new primary. Everybody should know this as version ${run.epoch}.`, "good");
    for (const r of st.redis)
      if (r.id !== chosen.id && r.id !== old && r.up && linked(r.id)) {
        Object.assign(r, { role: "replica", of: chosen.id });
        say(`${r.id} now copies ${chosen.id}.`);
      }
    Object.assign(x, { run: null, sdown: false, odown: false, pendingSince: null });
    for (const q of Object.values(x.peers)) q.down = false;
    hello(st, say);
  }
}

/** Sentinels read each other's hello messages: the higher configuration epoch wins. */
function hello(st: SentinelState, say: (t: string, k?: Kind) => void) {
  const linked = (x: string, y: string) => st.cut[boxOf(x)] === st.cut[boxOf(y)];
  for (const x of st.sentinels)
    for (const y of st.sentinels) {
      if (x === y || !x.up || !y.up || !linked(x.id, y.id)) continue;
      x.epoch = Math.max(x.epoch, y.epoch);
      if (y.config.epoch <= x.config.epoch) continue;
      x.config = { ...y.config };
      Object.assign(x, { run: null, sdown: false, odown: false, pendingSince: null });
      say(`${x.id}: +switch-master. It hears from ${y.id} that ${x.config.primary} is the primary.`);
    }
  // A server whose role contradicts the configuration is corrected once that has lasted 8 seconds.
  for (const r of st.redis) {
    const boss = st.sentinels.find((x) => x.up && linked(x.id, r.id) && x.config.primary !== r.id && linked(x.id, x.config.primary) && (st.redis.find((q) => q.id === x.config.primary) as Redis).up);
    const wrong = r.up && !!boss && !st.sentinels.some((x) => x.run?.chosen === r.id) && (r.role === "primary" || r.of !== boss.config.primary);
    if (!wrong || !boss) {
      r.wrongSince = null;
      continue;
    }
    r.wrongSince ??= st.time;
    if (st.time - r.wrongSince < ROLE_GRACE) continue;
    const has = new Set((st.redis.find((q) => q.id === boss.config.primary) as Redis).data);
    const gone = r.data.filter((w) => !has.has(w)).length;
    say(`${boss.id}: +convert-to-slave. ${r.id} becomes a replica of ${boss.config.primary}${gone ? ` and throws away ${gone} change${gone === 1 ? "" : "s"} that only it had` : ""}.`, gone ? "bad" : "good");
    Object.assign(r, { role: "replica", of: boss.config.primary, acks: {}, wrongSince: null });
  }
}
