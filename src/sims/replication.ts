/**
 * Primary and replicas with real PSYNC decisions (masterTryPartialResynchronization in
 * replication.c): IDs, offsets, a fixed-size backlog, and ID shifting on promotion.
 */
export interface ReplCmd {
  /** Offset of the first byte of this command in the stream. */
  from: number;
  bytes: number;
  key: string;
  value: number;
}
export interface Replica {
  id: string;
  link: "up" | "down";
  state: "online" | "sync" | "offline";
  delay: number;
  replid: string;
  offset: number;
  data: Record<string, number>;
  inflight: { due: number; cmd: ReplCmd }[];
  /** Snapshot being transferred during a full sync. */
  transfer: { left: number; data: Record<string, number>; offset: number } | null;
  last: string;
  full: number;
  partial: number;
}
export interface ReplState {
  time: number;
  primary: { id: string; up: boolean; replid: string; replid2: string; second: number; offset: number; data: Record<string, number>; backlog: ReplCmd[]; backlogSize: number };
  replicas: Replica[];
  seq: number;
  log: { at: number; text: string; kind: "info" | "good" | "bad" }[];
}

const newId = (n: number) => ["8371b4fb", "c2f0a96d", "5e17d03a", "e94c2b81", "17ab66f0", "b3d85c4e"][n % 6];
export const CMD_BYTES = 30;
export const FULL_SYNC_TICKS = 6;

export function initRepl(): ReplState {
  const data = { "cart:1": 1, "cart:2": 1 };
  const mk = (id: string, delay: number): Replica => ({
    id, link: "up", state: "online", delay, replid: newId(0), offset: 0, data: { ...data }, inflight: [], transfer: null, last: "connected", full: 0, partial: 0,
  });
  return {
    time: 0,
    primary: { id: "node-a", up: true, replid: newId(0), replid2: "0".repeat(8), second: -1, offset: 0, data, backlog: [], backlogSize: 240 },
    replicas: [mk("node-b", 1), mk("node-c", 3)],
    seq: 1,
    log: [{ at: 0, text: "node-a is the primary. node-b and node-c are its replicas and have the same data.", kind: "info" }],
  };
}

export type ReplAction =
  | { type: "write"; key: string }
  | { type: "tick" }
  | { type: "disconnect"; id: string }
  | { type: "reconnect"; id: string }
  | { type: "delay"; id: string; delay: number }
  | { type: "backlog"; size: number }
  | { type: "failover" }
  | { type: "reset" };

/** What a replica sends when it has no complete copy: PSYNC ? -1. */
const NO_ID = "?";

/** The decision itself, kept pure so it can be tested against the source. */
export function canPartial(p: ReplState["primary"], replid: string, want: number): { ok: boolean; why: string } {
  if (replid === NO_ID) return { ok: false, why: "it has no complete copy that it could continue" };
  if (replid !== p.replid && (replid !== p.replid2 || want > p.second))
    return { ok: false, why: replid === p.replid2 ? `the old ID is only valid up to offset ${p.second}, and the replica asked for ${want}` : `this primary doesn't know the replication ID ${replid}` };
  const first = p.backlog[0]?.from ?? p.offset + 1;
  if (want < first) return { ok: false, why: `byte ${want} is no longer in the backlog, which now starts at byte ${first}` };
  if (want > p.offset + 1) return { ok: false, why: `the replica asked for byte ${want}, but the primary has only reached byte ${p.offset}` };
  return { ok: true, why: want > p.offset ? "the replica has missed nothing" : `byte ${want} is still in the backlog, which starts at byte ${first}` };
}

function trim(backlog: ReplCmd[], size: number): ReplCmd[] {
  let total = backlog.reduce((n, c) => n + c.bytes, 0);
  let i = 0;
  // The lab keeps whole commands only. Anything older than `size` bytes is unreachable.
  while (i < backlog.length && total > size) total -= backlog[i++].bytes;
  return backlog.slice(i);
}

export function replReducer(s: ReplState, a: ReplAction): ReplState {
  const logs = [...s.log];
  const log = (text: string, kind: "info" | "good" | "bad" = "info") => logs.push({ at: s.time, text, kind });
  const done = (x: Partial<ReplState>): ReplState => ({ ...s, ...x, log: logs.slice(-60) });
  const upd = (id: string, f: (r: Replica) => Replica) => s.replicas.map((r) => (r.id === id ? f(r) : r));
  const p = s.primary;

  const psync = (r: Replica, prim: ReplState["primary"]): Replica => {
    const want = r.replid === NO_ID ? -1 : r.offset + 1;
    const d = canPartial(prim, r.replid, want);
    if (d.ok) {
      const missed = prim.backlog.filter((c) => c.from >= want);
      log(`${r.id} sent PSYNC ${r.replid} ${want}. The primary answered +CONTINUE (partial sync), because ${d.why}. It sends ${missed.reduce((n, c) => n + c.bytes, 0)} bytes.`, "good");
      return {
        ...r, link: "up", state: "online", replid: prim.replid, transfer: null, partial: r.partial + 1, last: "partial resync",
        inflight: missed.map((cmd) => ({ due: s.time + r.delay, cmd })),
      };
    }
    log(`${r.id} sent PSYNC ${r.replid} ${want}. The primary answered +FULLRESYNC (full sync), because ${d.why}. It sends all the data again.`, "bad");
    return {
      ...r, link: "up", state: "sync", replid: prim.replid, inflight: [], full: r.full + 1, last: "full resync",
      transfer: { left: FULL_SYNC_TICKS, data: { ...prim.data }, offset: prim.offset },
    };
  };

  switch (a.type) {
    case "reset":
      return initRepl();
    case "write": {
      const cmd: ReplCmd = { from: p.offset + 1, bytes: CMD_BYTES, key: a.key, value: (p.data[a.key] ?? 0) + 1 };
      const backlog = trim([...p.backlog, cmd], p.backlogSize);
      return done({
        primary: { ...p, offset: p.offset + CMD_BYTES, data: { ...p.data, [a.key]: cmd.value }, backlog },
        replicas: s.replicas.map((r) => (r.link === "up" ? { ...r, inflight: [...r.inflight, { due: s.time + r.delay, cmd }] } : r)),
      });
    }
    case "tick": {
      const time = s.time + 1;
      const replicas = s.replicas.map((r) => {
        let n = r;
        if (n.transfer) {
          const left = n.transfer.left - 1;
          if (left > 0) return { ...n, transfer: { ...n.transfer, left } };
          log(`${n.id} loaded the full copy, which goes up to byte ${n.transfer.offset}. Now it gets the changes that came after it.`, "good");
          n = { ...n, data: { ...n.transfer.data }, offset: n.transfer.offset, transfer: null, state: "online" };
        }
        if (n.link !== "up") return n;
        // One connection delivers in order, so a later change can't overtake an earlier one.
        const wait = n.inflight.findIndex((f) => f.due > time);
        const due = wait < 0 ? n.inflight : n.inflight.slice(0, wait);
        if (!due.length) return n;
        const data = { ...n.data };
        let offset = n.offset;
        for (const { cmd } of due) {
          if (cmd.from <= offset) continue;
          data[cmd.key] = cmd.value;
          offset = cmd.from + cmd.bytes - 1;
        }
        return { ...n, data, offset, inflight: n.inflight.slice(due.length) };
      });
      return { ...done({ replicas }), time };
    }
    case "disconnect":
      log(`The connection to ${a.id} broke. The primary goes on accepting changes.`, "bad");
      return done({ replicas: upd(a.id, (r) => ({ ...r, link: "down", state: "offline", replid: r.state === "sync" ? NO_ID : r.replid, inflight: [], transfer: null, last: "link down" })) });
    case "reconnect":
      return done({ replicas: upd(a.id, (r) => (r.link === "up" ? r : psync(r, p))) });
    case "delay":
      return done({ replicas: upd(a.id, (r) => ({ ...r, delay: a.delay })) });
    case "backlog":
      return done({ primary: { ...p, backlogSize: a.size, backlog: trim(p.backlog, a.size) } });
    case "failover": {
      const online = s.replicas.filter((r) => r.state === "online");
      if (!online.length) {
        log("No replica is connected with a complete copy, so none can take over.", "bad");
        return done({});
      }
      const best = online.reduce((x, y) => (y.offset > x.offset ? y : x));
      const lost = p.offset - best.offset;
      const replid = newId(s.seq);
      const np: ReplState["primary"] = {
        id: best.id, up: true, replid, replid2: best.replid, second: best.offset + 1, offset: best.offset, data: { ...best.data },
        // The promoted replica kept its own copy of the stream it received.
        backlog: p.backlog.filter((c) => c.from <= best.offset), backlogSize: p.backlogSize,
      };
      log(`${p.id} crashed. ${best.id} has the highest offset (${best.offset}), so it becomes the new primary. Its new replication ID is ${replid}. It also accepts the old ID ${best.replid} for requests up to offset ${best.offset + 1}.`, "bad");
      if (lost > 0) log(`${lost / CMD_BYTES} confirmed change${lost === CMD_BYTES ? "" : "s"} (${lost} bytes) never reached ${best.id}. ${lost === CMD_BYTES ? "It is" : "They are"} lost.`, "bad");
      const others = s.replicas.filter((r) => r.id !== best.id).map((r) => (r.link === "up" ? psync({ ...r, replid: r.state === "sync" ? NO_ID : r.replid, inflight: [], transfer: null }, np) : r));
      const old: Replica = {
        id: p.id, link: "down", state: "offline", delay: 1, replid: p.replid, offset: p.offset, data: { ...p.data }, inflight: [], transfer: null, last: "crashed", full: 0, partial: 0,
      };
      return done({ primary: np, replicas: [...others, old].sort((x, y) => x.id.localeCompare(y.id)), seq: s.seq + 1 });
    }
  }
}
