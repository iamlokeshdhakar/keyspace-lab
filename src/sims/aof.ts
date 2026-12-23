/**
 * The append-only file as three places data can be: the server's buffer, the kernel's page
 * cache, and the disk. Follows feedAppendOnlyFile and flushAppendOnlyFile in aof.c.
 * One step is 100 ms. The kernel's own flush is modelled as every 30 s, a common Linux default.
 */
export type Fsync = "always" | "everysec" | "no";
export interface AofEntry {
  id: number;
  cmd: string;
  key: string;
  bytes: number;
  /** A client has been told OK. */
  acked: boolean;
}
export interface AofState {
  up: boolean;
  policy: Fsync;
  time: number;
  nextId: number;
  data: Record<string, number>;
  buffer: AofEntry[];
  cache: AofEntry[];
  disk: AofEntry[];
  base: { seq: number; data: Record<string, number> };
  incrSeq: number;
  /** The oldest incremental file that is still needed. More than one is in use during a rewrite, or after one that failed. */
  incrFrom: number;
  rewrite: { left: number; snapshot: Record<string, number>; before: number } | null;
  lastFsync: number;
  fsyncs: number;
  log: { at: number; text: string; kind: "info" | "good" | "bad" }[];
  outcome: { lostAcked: number; lostUnacked: number; before: Record<string, number>; back: boolean } | null;
}

const respLen = (args: string[]) => `*${args.length}\r\n`.length + args.reduce((n, a) => n + `$${a.length}\r\n${a}\r\n`.length, 0);

export function initAof(policy: Fsync = "everysec"): AofState {
  return {
    up: true, policy, time: 0, nextId: 1, data: {}, buffer: [], cache: [], disk: [],
    // With an empty dataset Redis writes an empty base file at once (aofOpenIfNeededOnServerStart).
    base: { seq: 1, data: {} }, incrSeq: 1, incrFrom: 1, rewrite: null,
    lastFsync: 0, fsyncs: 0, log: [{ at: 0, text: `The server is running with the settings appendonly yes and appendfsync ${policy}.`, kind: "info" }], outcome: null,
  };
}

export type AofAction =
  | { type: "write"; key: string }
  | { type: "tick" }
  | { type: "policy"; policy: Fsync }
  | { type: "kill" }
  | { type: "power" }
  | { type: "restart" }
  | { type: "rewrite" }
  | { type: "reset" };

export const incrBytes = (s: AofState) => [...s.disk, ...s.cache].reduce((n, e) => n + e.bytes, 0);

export function aofReducer(s: AofState, a: AofAction): AofState {
  const log = (text: string, kind: "info" | "good" | "bad" = "info") => [...s.log, { at: s.time, text, kind }].slice(-60);
  const fsync = (x: AofState): AofState => ({ ...x, disk: [...x.disk, ...x.cache], cache: [], lastFsync: x.time, fsyncs: x.fsyncs + 1 });
  switch (a.type) {
    case "reset":
      return initAof(s.policy);
    case "policy":
      return { ...s, policy: a.policy, log: log(`You changed the setting: CONFIG SET appendfsync ${a.policy}`) };
    case "write": {
      if (!s.up) return s;
      const e: AofEntry = { id: s.nextId, cmd: `INCR ${a.key}`, key: a.key, bytes: respLen(["INCR", a.key]), acked: false };
      return { ...s, nextId: s.nextId + 1, data: { ...s.data, [a.key]: (s.data[a.key] ?? 0) + 1 }, buffer: [...s.buffer, e], outcome: null };
    }
    case "tick": {
      if (!s.up) return { ...s, time: s.time + 100 };
      let n: AofState = { ...s, time: s.time + 100 };
      // beforeSleep: write() the buffer, fsync if the policy says so, and only then send replies.
      if (n.buffer.length) {
        n = { ...n, cache: [...n.cache, ...n.buffer.map((e) => ({ ...e, acked: true }))], buffer: [] };
        if (n.policy === "always") n = fsync(n);
      }
      if (n.policy === "everysec" && n.cache.length && n.time - n.lastFsync >= 1000) n = fsync(n);
      if (n.policy === "no" && n.cache.length && n.time - n.lastFsync >= 30000) n = fsync(n);
      if (n.rewrite) {
        const left = n.rewrite.left - 1;
        if (left > 0) n = { ...n, rewrite: { ...n.rewrite, left } };
        else {
          const data = n.rewrite.snapshot;
          const seq = n.base.seq + 1;
          const keepFrom = n.rewrite.before;
          n = {
            ...n,
            base: { seq, data },
            incrFrom: n.incrSeq,
            disk: n.disk.filter((e) => e.id >= keepFrom),
            cache: n.cache.filter((e) => e.id >= keepFrom),
            rewrite: null,
            log: [...n.log, { at: n.time, text: `The rewrite is finished. Redis now needs only base.${seq} and incr.${n.incrSeq}. It deleted the older files.`, kind: "good" as const }],
          };
        }
      }
      return n;
    }
    case "rewrite":
      if (!s.up || s.rewrite) return s;
      return {
        ...s,
        incrSeq: s.incrSeq + 1,
        rewrite: { left: 12, snapshot: { ...s.data }, before: s.nextId },
        // rewriteAppendOnlyFileBackground flushes the buffer before it forks.
        cache: [...s.cache, ...s.buffer.map((e) => ({ ...e, acked: true }))],
        buffer: [],
        log: log(`BGREWRITEAOF: Redis opened the new file incr.${s.incrSeq + 1} for new changes. Then it made a child process, which writes the current data to a new base file.`),
      };
    case "kill":
    case "power": {
      if (!s.up) return s;
      const gone = a.type === "kill" ? s.buffer : [...s.buffer, ...s.cache];
      return {
        ...s,
        up: false,
        rewrite: null,
        // A killed process leaves the page cache with the kernel, which still writes it out.
        disk: a.type === "kill" ? [...s.disk, ...s.cache] : s.disk,
        cache: [],
        buffer: [],
        outcome: { lostAcked: gone.filter((e) => e.acked).length, lostUnacked: gone.filter((e) => !e.acked).length, before: s.data, back: false },
        log: log(
          a.type === "kill"
            ? "The Redis process was killed. Its buffer is gone. Linux still has the page cache and writes it to the disk."
            : "The power was cut. The buffer and the page cache are both gone. Only the disk is left.",
          "bad",
        ),
      };
    }
    case "restart": {
      if (s.up) return s;
      const data: Record<string, number> = { ...s.base.data };
      for (const e of s.disk) data[e.key] = (data[e.key] ?? 0) + 1;
      return {
        ...s,
        up: true,
        data,
        lastFsync: s.time,
        outcome: s.outcome ? { ...s.outcome, back: true } : null,
        log: log(`Redis started again. It loaded base.${s.base.seq} and repeated ${s.disk.length} command${s.disk.length === 1 ? "" : "s"} from the log.`, "good"),
      };
    }
  }
}
