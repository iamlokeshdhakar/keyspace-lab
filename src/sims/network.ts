/**
 * Models for the networking labs. Round trips, transfer times and pools are arithmetic on the reader's inputs.
 * Output buffer limits follow checkClientOutputBufferLimits in networking.c (8.12.2), including
 * the rule that a replica limit below repl-backlog-size counts as repl-backlog-size.
 */

/* ------------------------------------------------------------- pipelining */

export interface PipeInput { n: number; depth: number; rttMs: number; serverUs: number; replyBytes: number }
export interface PipeResult {
  batches: number;
  totalMs: number;
  perSec: number;
  /** Time spent waiting on the network, as a share of the total. */
  netShare: number;
  /** Largest reply that piles up for one batch, in bytes. */
  batchReply: number;
  /** Reply bytes that don't fit the 16 KB static buffer and go to the reply list. */
  spill: number;
}

/** PROTO_REPLY_CHUNK_BYTES in server.h. */
export const REPLY_BUF = 16 * 1024;

export function pipeline(x: PipeInput): PipeResult {
  const depth = Math.max(1, Math.min(x.depth, x.n));
  const batches = Math.ceil(x.n / depth);
  const serverMs = (x.n * x.serverUs) / 1000;
  const totalMs = batches * x.rttMs + serverMs;
  const batchReply = depth * x.replyBytes;
  return { batches, totalMs, perSec: totalMs ? (x.n / totalMs) * 1000 : 0, netShare: totalMs ? (batches * x.rttMs) / totalMs : 0, batchReply, spill: Math.max(0, batchReply - REPLY_BUF) };
}

/* ------------------------------------------------------------- big answers */

/** How long one answer needs, and how much of the line all answers together fill. */
export function transfer(x: { kb: number; mbit: number; rttMs: number; perSec: number }): { sendMs: number; totalMs: number; lineShare: number; maxPerSec: number } {
  const bits = x.kb * 1000 * 8;
  const sendMs = bits / (x.mbit * 1000);
  return { sendMs, totalMs: x.rttMs + sendMs, lineShare: (x.perSec * bits) / (x.mbit * 1e6), maxPerSec: (x.mbit * 1e6) / bits };
}

/* ------------------------------------------------------------------ pools */

export interface PoolInput { apps: number; pool: number; rps: number; rttMs: number; serverMs: number; maxclients: number; perRequest: boolean }
export interface PoolResult {
  /** Connections the server holds. */
  connections: number;
  refused: number;
  /** Average connections busy per app, Little's law. */
  busy: number;
  utilisation: number;
  /** Share of requests that find every pooled connection busy (Erlang C). */
  pWait: number;
  /** Mean time spent waiting for a connection, ms. Infinity when the pool can't keep up. */
  waitMs: number;
  /** Mean time per request, ms. */
  latencyMs: number;
}

function erlangC(c: number, a: number): number {
  if (a >= c) return 1;
  let term = 1;
  let sum = 1;
  for (let k = 1; k < c; k++) {
    term *= a / k;
    sum += term;
  }
  const last = (term * a) / c / (1 - a / c);
  return last / (sum + last);
}

export function poolModel(x: PoolInput): PoolResult {
  // A request holds its connection for one round trip plus the server's time.
  const hold = x.rttMs + x.serverMs;
  if (x.perRequest) {
    // A new connection per request adds one trip for the TCP handshake. A password would add another.
    const held = hold + x.rttMs;
    const busy = (x.rps * held) / 1000;
    const connections = Math.ceil(busy * x.apps);
    return { connections, refused: Math.max(0, connections - x.maxclients), busy, utilisation: 1, pWait: 0, waitMs: 0, latencyMs: held };
  }
  const busy = (x.rps * hold) / 1000;
  const connections = x.apps * x.pool;
  const pWait = erlangC(x.pool, busy);
  const waitMs = busy >= x.pool ? Infinity : (pWait * hold) / (x.pool - busy);
  return { connections, refused: Math.max(0, connections - x.maxclients), busy, utilisation: busy / x.pool, pWait, waitMs, latencyMs: hold + waitMs };
}

/* ---------------------------------------------------------------- buffers */

export type ClientClass = "normal" | "replica" | "pubsub";
export interface Limit { hardMb: number; softMb: number; softSec: number }
/** clientBufferLimitsDefaults in config.c. */
export const OBUF_DEFAULTS: Record<ClientClass, Limit> = {
  normal: { hardMb: 0, softMb: 0, softSec: 0 },
  replica: { hardMb: 256, softMb: 64, softSec: 60 },
  pubsub: { hardMb: 32, softMb: 8, softSec: 60 },
};

export interface BufState {
  t: number;
  mb: number;
  softSince: number | null;
  closed: string | null;
  history: number[];
  log: { at: number; text: string; kind: "info" | "good" | "bad" }[];
}
export interface BufConfig { cls: ClientClass; limit: Limit; inMbps: number; outMbps: number; backlogMb: number; maxClientsMb: number; othersMb: number }

export const initBuf = (): BufState => ({ t: 0, mb: 0, softSince: null, closed: null, history: [], log: [] });

/** The limits that apply after the replica adjustment. */
export function effective(c: BufConfig): { hard: number; soft: number } {
  const raise = (x: number) => (c.cls === "replica" && x && x < c.backlogMb ? c.backlogMb : x);
  return { hard: raise(c.limit.hardMb), soft: raise(c.limit.softMb) };
}

/** One second: the server appends replies, the client reads, then the limits are checked. */
export function bufTick(s: BufState, c: BufConfig): BufState {
  if (s.closed) return s;
  const t = s.t + 1;
  const mb = Math.max(0, s.mb + c.inMbps - c.outMbps);
  const { hard, soft } = effective(c);
  const history = [...s.history, mb].slice(-120);
  const at = (text: string, kind: "info" | "good" | "bad" = "bad") => [...s.log, { at: t, text, kind }].slice(-30);
  if (c.limit.hardMb && mb >= hard) return { ...s, t, mb, history, closed: "hard", log: at(`${mb} MB are waiting. That is the hard limit of ${hard} MB, so Redis closes the connection at once.`) };
  if (c.maxClientsMb && c.cls !== "replica" && mb + c.othersMb >= c.maxClientsMb)
    return { ...s, t, mb, history, closed: "evicted", log: at(`All clients together need ${mb + c.othersMb} MB, and maxmemory-clients allows ${c.maxClientsMb}. This client needs the most, so Redis closes its connection.`) };
  let softSince = s.softSince;
  let log = s.log;
  if (c.limit.softMb && mb >= soft) {
    if (softSince === null) {
      softSince = t;
      log = at(`More than the soft limit of ${soft} MB. The clock starts.`, "info");
    } else if (t - softSince > c.limit.softSec)
      return { ...s, t, mb, history, softSince, closed: "soft", log: at(`More than ${soft} MB for over ${c.limit.softSec} seconds. Redis closes the connection.`) };
  } else if (softSince !== null) {
    softSince = null;
    log = at("Below the soft limit again. The clock goes back to 0.", "good");
  }
  return { ...s, t, mb, softSince, history, log };
}
