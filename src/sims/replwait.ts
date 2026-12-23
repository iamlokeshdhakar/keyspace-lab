/**
 * WAIT and WAITAOF against two replicas, then a failover. Follows waitCommand, waitaofCommand,
 * processClientsWaitingReplicas and replicationSendAck in replication.c (8.12.2): a blocked
 * WAIT makes the primary send REPLCONF GETACK once per loop; a replica answers with its applied
 * offset and, if its AOF is on, the offset it has fsynced (FACK). Replicas also ACK once a second.
 * One step is 100 ms and one write is 30 bytes of stream.
 */
export type Aof = "off" | "everysec" | "always";
export type RepId = "replica-a" | "replica-b";
interface Msg { at: number; kind: "data" | "getack"; to: number }
interface Ack { at: number; from: RepId; off: number; fack: number }
export interface Rep { id: RepId; delay: number; aof: Aof; up: boolean; offset: number; fsynced: number; inbox: Msg[] }
export interface Write {
  id: number;
  off: number;
  kind: "set" | "wait" | "waitaof";
  need: number;
  local: number;
  deadline: number;
  /** What the client was told, or null while it waits. */
  reply: string | null;
  /** The replica count in the reply, for WAIT and WAITAOF. */
  count: number | null;
}
export interface WaitState {
  t: number;
  up: boolean;
  offset: number;
  aof: Aof;
  fsynced: number;
  reps: Rep[];
  acks: Ack[];
  ackOff: Record<RepId, number>;
  aofOff: Record<RepId, number>;
  writes: Write[];
  promoted: RepId | null;
  log: { at: number; text: string; kind: "info" | "good" | "bad" }[];
}

export const CMD = 30;
const STEP_MS = 100;

export function initWait(): WaitState {
  return {
    t: 0, up: true, offset: 0, aof: "off", fsynced: -1,
    reps: [
      { id: "replica-a", delay: 2, aof: "off", up: true, offset: 0, fsynced: -1, inbox: [] },
      { id: "replica-b", delay: 6, aof: "off", up: true, offset: 0, fsynced: -1, inbox: [] },
    ],
    acks: [], ackOff: { "replica-a": 0, "replica-b": 0 }, aofOff: { "replica-a": 0, "replica-b": 0 },
    writes: [], promoted: null, log: [{ at: 0, text: "There is a primary with two replicas. The primary answers its clients without waiting for them.", kind: "info" }],
  };
}

export type WaitAction =
  | { type: "write"; kind: "set" | "wait" | "waitaof"; need: number; local: number; timeoutMs: number }
  | { type: "tick" }
  | { type: "delay"; id: RepId; delay: number }
  | { type: "repAof"; id: RepId; aof: Aof }
  | { type: "aof"; aof: Aof }
  | { type: "powercut"; id: RepId }
  | { type: "restart"; id: RepId }
  | { type: "crash" }
  | { type: "promote" }
  | { type: "reset" };

const counts = (s: WaitState, w: Write) => {
  const ok = s.reps.filter((r) => r.up && (w.kind === "waitaof" ? s.aofOff[r.id] : s.ackOff[r.id]) >= w.off).length;
  const local = s.fsynced >= w.off ? 1 : 0;
  return { ok, local };
};
const replyFor = (w: Write, ok: number, local: number) => (w.kind === "wait" ? `(integer) ${ok}` : `1) (integer) ${local} 2) (integer) ${ok}`);

function settle(s: WaitState): WaitState {
  let log = s.log;
  const writes = s.writes.map((w) => {
    if (w.reply !== null || w.kind === "set") return w;
    const { ok, local } = counts(s, w);
    const done = ok >= w.need && (w.kind === "wait" || local >= w.local);
    const late = w.deadline > 0 && s.t >= w.deadline;
    if (!done && !late) return w;
    log = [...log, { at: s.t, text: `Change ${w.id}: ${w.kind.toUpperCase()} answers ${replyFor(w, ok, local)}${done ? "" : ", because the time is over"}.`, kind: done ? ("good" as const) : ("bad" as const) }];
    return { ...w, reply: replyFor(w, ok, local), count: ok };
  });
  return { ...s, writes, log };
}

export function waitReducer(s: WaitState, a: WaitAction): WaitState {
  const say = (text: string, kind: "info" | "good" | "bad" = "info") => [...s.log, { at: s.t, text, kind }].slice(-40);
  switch (a.type) {
    case "reset":
      return initWait();
    case "delay":
      return { ...s, reps: s.reps.map((r) => (r.id === a.id ? { ...r, delay: a.delay } : r)) };
    case "repAof":
      return { ...s, reps: s.reps.map((r) => (r.id === a.id ? { ...r, aof: a.aof, fsynced: a.aof === "off" ? -1 : r.offset } : r)), log: say(`${a.id} now has ${a.aof === "off" ? "no log" : `a log with appendfsync ${a.aof}`}.`) };
    case "aof":
      return { ...s, aof: a.aof, fsynced: a.aof === "off" ? -1 : s.offset, log: say(`The primary now has ${a.aof === "off" ? "no log" : `a log with appendfsync ${a.aof}`}.`) };
    case "write": {
      if (!s.up || s.promoted) return s;
      const offset = s.offset + CMD;
      const id = s.writes.length + 1;
      let reps = s.reps.map((r) => (r.up ? { ...r, inbox: [...r.inbox, { at: s.t + r.delay, kind: "data" as const, to: offset }] } : r));
      const w: Write = { id, off: offset, kind: a.kind, need: a.need, local: a.local, deadline: a.timeoutMs ? s.t + Math.ceil(a.timeoutMs / STEP_MS) : 0, reply: null, count: null };
      let n: WaitState = { ...s, offset, reps, fsynced: s.aof === "always" ? offset : s.fsynced };
      if (a.kind === "set") return { ...n, writes: [...s.writes, { ...w, reply: "OK" }], log: say(`Change ${id}: SET answers OK at once. The offset is ${offset}.`) };
      if (a.kind === "waitaof" && a.local && s.aof === "off")
        return { ...n, writes: [...s.writes, { ...w, reply: "(error) WAITAOF cannot be used when numlocal is set but appendonly is disabled" }], log: say(`Change ${id}: SET is done, but WAITAOF 1 gives an error, because the primary has no log.`, "bad") };
      const { ok, local } = counts(n, w);
      if (ok >= w.need && (a.kind === "wait" || local >= w.local)) return { ...n, writes: [...s.writes, { ...w, reply: replyFor(w, ok, local), count: ok }] };
      // Blocked: beforeSleep sends one REPLCONF GETACK to every replica.
      reps = reps.map((r) => (r.up ? { ...r, inbox: [...r.inbox, { at: s.t + r.delay, kind: "getack" as const, to: offset }] } : r));
      n = { ...n, reps, writes: [...s.writes, w] };
      return { ...n, log: say(`Change ${id}: ${a.kind === "wait" ? `WAIT ${a.need}` : `WAITAOF ${a.local} ${a.need}`} lets the client wait. The primary asks the replicas: "How far are you?"`) };
    }
    case "tick": {
      const t = s.t + 1;
      const acks = [...s.acks];
      const reps = s.reps.map((r) => {
        if (!r.up) return r;
        let { offset, fsynced } = r;
        for (const m of r.inbox.filter((m) => m.at <= t)) {
          if (m.kind === "data") offset = Math.max(offset, m.to);
          else acks.push({ at: t + r.delay, from: r.id, off: offset, fack: fsynced });
        }
        // The FACK above was computed before this turn's fsync, as in replicationSendAck.
        if (r.aof === "always" || (r.aof === "everysec" && t % 10 === 0)) fsynced = offset;
        if (t % 10 === 0) acks.push({ at: t + r.delay, from: r.id, off: offset, fack: fsynced });
        return { ...r, offset, fsynced, inbox: r.inbox.filter((m) => m.at > t) };
      });
      const arrived = s.up ? acks.filter((x) => x.at <= t) : [];
      const ackOff = { ...s.ackOff };
      const aofOff = { ...s.aofOff };
      for (const x of arrived) {
        ackOff[x.from] = Math.max(ackOff[x.from], x.off);
        aofOff[x.from] = Math.max(aofOff[x.from], x.fack);
      }
      const fsynced = s.aof === "everysec" && t % 10 === 0 ? s.offset : s.fsynced;
      const n: WaitState = { ...s, t, reps, acks: acks.filter((x) => x.at > t), ackOff, aofOff, fsynced };
      return s.up ? settle(n) : n;
    }
    case "powercut": {
      const r = s.reps.find((x) => x.id === a.id)!;
      if (!r.up) return s;
      return { ...s, reps: s.reps.map((x) => (x.id === a.id ? { ...x, up: false, inbox: [] } : x)), acks: s.acks.filter((x) => x.from !== a.id), ackOff: { ...s.ackOff, [a.id]: 0 }, aofOff: { ...s.aofOff, [a.id]: 0 }, log: say(`${a.id} has no power. Its memory is gone${r.aof === "off" ? ", and it has no log" : `, but its log on the disk goes up to offset ${Math.max(0, r.fsynced)}`}.`, "bad") };
    }
    case "restart": {
      const r = s.reps.find((x) => x.id === a.id)!;
      if (r.up) return s;
      const back = r.aof === "off" ? 0 : Math.max(0, r.fsynced);
      // It reconnects and is sent what it lacks; a dead primary sends nothing.
      const inbox = s.up && !s.promoted ? [{ at: s.t + r.delay, kind: "data" as const, to: s.offset }] : [];
      return { ...s, reps: s.reps.map((x) => (x.id === a.id ? { ...x, up: true, offset: back, fsynced: x.aof === "off" ? -1 : back, inbox } : x)), log: say(`${a.id} starts again with offset ${back}${r.aof === "off" ? ". It is empty" : ", from its log"}.`) };
    }
    case "crash": {
      if (!s.up) return s;
      const lost = s.writes.filter((w) => w.reply === null).length;
      // The machine is gone: bytes not yet delivered are lost, waiting clients are cut off.
      return {
        ...s, up: false, acks: [],
        reps: s.reps.map((r) => ({ ...r, inbox: [] })),
        writes: s.writes.map((w) => (w.reply === null ? { ...w, reply: "no answer, connection lost" } : w)),
        log: say(`The computer of the primary breaks at offset ${s.offset}.${lost ? ` ${lost === 1 ? "One waiting client gets" : `${lost} waiting clients get`} no answer.` : ""}`, "bad"),
      };
    }
    case "promote": {
      if (s.up || s.promoted) return s;
      const cands = s.reps.filter((r) => r.up);
      if (!cands.length) return { ...s, log: say("No replica is running, so none can take over.", "bad") };
      const best = cands.reduce((b, r) => (r.offset > b.offset ? r : b));
      const lost = s.writes.filter((w) => w.reply !== null && !w.reply.startsWith("(error)") && w.off > best.offset);
      return {
        ...s,
        promoted: best.id,
        log: say(`${best.id} has the highest offset, ${best.offset}, and becomes the new primary. ${lost.length ? `Lost, although the client got an answer: change ${lost.map((w) => w.id).join(", ")}.` : "All changes with an answer are still there."}`, lost.length ? "bad" : "good"),
      };
    }
  }
}

/** For each write a client heard back about: is it on the promoted replica? */
export function survivors(s: WaitState): { w: Write; kept: boolean }[] {
  const p = s.reps.find((r) => r.id === s.promoted);
  if (!p) return [];
  return s.writes.filter((w) => w.reply !== null).map((w) => ({ w, kept: w.off <= p.offset }));
}
