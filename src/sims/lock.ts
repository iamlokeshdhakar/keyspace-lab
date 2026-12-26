/**
 * Two workers, a lock that ends by itself, and the storage that the lock protects. There is one Redis server for the simple
 * lock, and five separate ones for Redlock. A server keeps a key until its own clock says that the time is over, as
 * keyIsExpired() does. The workers follow the algorithm in the documentation about distributed locks.
 */

export type LockVariant = "basic" | "fencing" | "redlock";
export type Who = "A" | "B";
export interface LockNode {
  up: boolean;
  /** How far this node's clock is ahead of real time, in ms. */
  skew: number;
  /** Down until this time after a delayed restart. */
  backAt: number;
  key: { token: string; expiresAt: number } | null;
}
export interface LockClient {
  token: string | null;
  fence: number | null;
  /** Until when this client believes it holds the lock, by its own clock. */
  validUntil: number;
  paused: boolean;
  tries: number;
}
export interface LockState {
  variant: LockVariant;
  t: number;
  ttl: number;
  release: "del" | "delex";
  checkTokens: boolean;
  delayedRestart: boolean;
  nodes: LockNode[];
  clients: Record<Who, LockClient>;
  fenceCounter: number;
  storage: { value: string; maxFence: number; writes: { by: Who; fence: number | null; ok: boolean; safe: boolean }[] };
  violations: number;
  log: { at: number; text: string; kind: "info" | "good" | "bad" }[];
}
export type LockAction =
  | { type: "acquire"; who: Who }
  | { type: "extend"; who: Who }
  | { type: "release"; who: Who }
  | { type: "write"; who: Who }
  | { type: "pause"; who: Who; on: boolean }
  | { type: "tick"; ms: number }
  | { type: "ttl"; ms: number }
  | { type: "mode"; release: "del" | "delex" }
  | { type: "checkTokens"; on: boolean }
  | { type: "delayedRestart"; on: boolean }
  | { type: "node"; i: number; op: "stop" | "start" | "jump" | "restart" }
  | { type: "reset" };

/** One round trip to a node that answers, and the per-node timeout for one that doesn't. */
export const NODE_MS = 5;
export const NODE_TIMEOUT_MS = 50;
export const JUMP_MS = 8000;
/** Two clocks never run at the same speed. The lab takes off 1% of the time and 2 ms for that. */
export const drift = (ttl: number) => Math.round(ttl * 0.01) + 2;

const client = (): LockClient => ({ token: null, fence: null, validUntil: 0, paused: false, tries: 0 });
export function initLock(variant: LockVariant = "basic"): LockState {
  return {
    variant,
    t: 0,
    ttl: 10000,
    release: "del",
    checkTokens: variant === "fencing",
    delayedRestart: false,
    nodes: Array.from({ length: variant === "redlock" ? 5 : 1 }, () => ({ up: true, skew: 0, backAt: 0, key: null })),
    clients: { A: client(), B: client() },
    fenceCounter: 33,
    storage: { value: "empty", maxFence: 0, writes: [] },
    violations: 0,
    log: [{ at: 0, text: variant === "redlock" ? "There are five separate Redis servers. None of them is a copy of another." : "One Redis server keeps the lock.", kind: "info" }],
  };
}

export const quorum = (s: LockState) => Math.floor(s.nodes.length / 2) + 1;
const nodeNow = (s: LockState, n: LockNode) => s.t + n.skew;
/** The key a node still has, after its own clock is consulted. */
export const liveKey = (s: LockState, n: LockNode) => (n.up && n.key && nodeNow(s, n) < n.key.expiresAt ? n.key : null);
/** How many nodes hold this client's token right now. */
export const holding = (s: LockState, who: Who) => s.nodes.filter((n) => s.clients[who].token !== null && liveKey(s, n)?.token === s.clients[who].token).length;
export const believes = (s: LockState, who: Who) => s.clients[who].token !== null && (s.clients[who].paused || s.t < s.clients[who].validUntil);

export function lockReducer(s: LockState, a: LockAction): LockState {
  const say = (x: LockState, text: string, kind: "info" | "good" | "bad" = "info"): LockState => ({ ...x, log: [...x.log, { at: x.t, text, kind }].slice(-50) });
  const setClient = (x: LockState, who: Who, c: Partial<LockClient>): LockState => ({ ...x, clients: { ...x.clients, [who]: { ...x.clients[who], ...c } } });
  const multi = s.nodes.length > 1;
  switch (a.type) {
    case "reset":
      return initLock(s.variant);
    case "ttl":
      return { ...s, ttl: a.ms };
    case "mode":
      return { ...s, release: a.release };
    case "checkTokens":
      return { ...s, checkTokens: a.on };
    case "delayedRestart":
      return { ...s, delayedRestart: a.on };
    case "pause":
      return say(setClient(s, a.who, { paused: a.on }), a.on ? `${a.who} stands still, for example because its program cleans up its memory. It notices nothing.` : `${a.who} goes on, exactly where it stopped.`, a.on ? "bad" : "info");
    case "tick": {
      const t = s.t + a.ms;
      const nodes = s.nodes.map((n) => (!n.up && n.backAt && t >= n.backAt ? { ...n, up: true, backAt: 0 } : n));
      let x: LockState = { ...s, t, nodes };
      for (const who of ["A", "B"] as Who[]) {
        const c = s.clients[who];
        if (c.token && s.t < c.validUntil && t >= c.validUntil && !c.paused) x = say(x, `The time of ${who} is over, and ${who} knows it. It no longer counts on the lock.`);
      }
      return x;
    }
    case "node": {
      const nodes = s.nodes.map((n, i) => {
        if (i !== a.i) return n;
        if (a.op === "stop") return { ...n, up: false };
        if (a.op === "start") return { ...n, up: true, backAt: 0 };
        if (a.op === "jump") return { ...n, skew: n.skew + JUMP_MS };
        return s.delayedRestart ? { ...n, up: false, key: null, backAt: s.t + s.ttl } : { ...n, up: true, key: null };
      });
      const text = {
        stop: `Server ${a.i + 1} can't be reached.`,
        start: `Server ${a.i + 1} answers again, with its data.`,
        jump: `The clock of server ${a.i + 1} jumps ${JUMP_MS / 1000} seconds ahead. Its keys end too early now.`,
        restart: s.delayedRestart ? `Server ${a.i + 1} starts again without its data. It stays away until all old locks are over.` : `Server ${a.i + 1} starts again at once, without its data. Its keys are gone.`,
      }[a.op];
      return say({ ...s, nodes }, text, a.op === "start" ? "info" : "bad");
    }
    case "acquire": {
      const me = s.clients[a.who];
      if (me.paused) return s;
      const token = `${a.who.toLowerCase()}-${me.tries + 1}`;
      const reached = s.nodes.filter((n) => n.up);
      const elapsed = multi ? (reached.length < s.nodes.length ? NODE_TIMEOUT_MS : NODE_MS) : NODE_MS;
      let got = 0;
      const nodes = s.nodes.map((n) => {
        if (!n.up || liveKey(s, n)) return n;
        got++;
        return { ...n, key: { token, expiresAt: nodeNow(s, n) + s.ttl } };
      });
      let x: LockState = { ...setClient({ ...s, nodes }, a.who, { tries: me.tries + 1 }), t: s.t + elapsed };
      const validity = s.ttl - elapsed - (multi ? drift(s.ttl) : 0);
      if (got >= quorum(s) && validity > 0) {
        const fence = s.variant === "fencing" ? s.fenceCounter + 1 : null;
        x = setClient({ ...x, fenceCounter: fence ?? x.fenceCounter }, a.who, { token, fence, validUntil: x.t + validity });
        const other: Who = a.who === "A" ? "B" : "A";
        const clash = believes(x, other);
        if (clash) x = { ...x, violations: x.violations + 1 };
        const how = multi ? `${got} of ${s.nodes.length} servers said OK, in ${elapsed} ms. The lock counts for ${s.ttl.toLocaleString("en-US")} - ${elapsed} - ${drift(s.ttl)} = ${validity.toLocaleString("en-US")} ms.` : `SET lock ${token} NX PX ${s.ttl} gives OK.`;
        return say(x, `${a.who} has the lock. ${how}${fence !== null ? ` INCR lock:number gives ${fence}.` : ""}${clash ? ` But ${other} thinks that it has the lock, too.` : ""}`, clash ? "bad" : "good");
      }
      // Failed: undo whatever was set, with the safe conditional delete.
      x = { ...x, nodes: x.nodes.map((n) => (n.key?.token === token ? { ...n, key: null } : n)) };
      x = setClient(x, a.who, { token: null, fence: null, validUntil: 0 });
      return say(x, multi ? `${a.who} got ${got} of ${s.nodes.length}. That isn't more than half${got ? ", so it gives them back" : ""}.` : `${a.who}: SET lock ${token} NX PX ${s.ttl} gives (nil). Somebody else has the lock.`, "info");
    }
    case "extend": {
      const me = s.clients[a.who];
      if (me.paused || !me.token) return s;
      let ok = 0;
      const nodes = s.nodes.map((n) => {
        if (liveKey(s, n)?.token !== me.token) return n;
        ok++;
        return { ...n, key: { token: me.token!, expiresAt: nodeNow(s, n) + s.ttl } };
      });
      if (ok >= quorum(s)) return say(setClient({ ...s, nodes }, a.who, { validUntil: s.t + s.ttl - NODE_MS - (multi ? drift(s.ttl) : 0) }), `${a.who}: SET lock ${me.token} IFEQ ${me.token} PX ${s.ttl} gives OK. The time starts again.`, "good");
      return say(setClient(s, a.who, { token: null, fence: null, validUntil: 0 }), `${a.who}: SET lock ${me.token} IFEQ ${me.token} gives (nil). The lock no longer belongs to ${a.who}.`, "bad");
    }
    case "release": {
      const me = s.clients[a.who];
      if (me.paused || !me.token) return s;
      let removed = 0;
      let stolen = 0;
      const nodes = s.nodes.map((n) => {
        const k = liveKey(s, n);
        if (!k) return n;
        if (s.release === "delex" && k.token !== me.token) return n;
        removed++;
        if (k.token !== me.token) stolen++;
        return { ...n, key: null };
      });
      const x = setClient({ ...s, nodes, violations: s.violations + (stolen ? 1 : 0) }, a.who, { token: null, fence: null, validUntil: 0 });
      if (stolen) return say(x, `${a.who}: DEL lock gives ${removed}. This was the lock of somebody else.`, "bad");
      return say(x, s.release === "delex" ? `${a.who}: DELEX lock IFEQ ${me.token} gives ${removed}.${removed ? "" : " It was no longer the lock of " + a.who + ", so nothing was deleted."}` : `${a.who}: DEL lock gives ${removed}.`, removed ? "good" : "info");
    }
    case "write": {
      const me = s.clients[a.who];
      if (me.paused || !me.token) return s;
      // Safe means a majority still holds this client's token, so nobody else can.
      const safe = holding(s, a.who) >= quorum(s);
      const rejected = s.checkTokens && me.fence !== null && me.fence < s.storage.maxFence;
      const storage = {
        value: rejected ? s.storage.value : `report of ${a.who}`,
        maxFence: rejected ? s.storage.maxFence : Math.max(s.storage.maxFence, me.fence ?? 0),
        writes: [...s.storage.writes, { by: a.who, fence: me.fence, ok: !rejected, safe }],
      };
      const x = { ...s, storage, violations: s.violations + (!safe && !rejected ? 1 : 0) };
      if (rejected) return say(x, `${a.who} writes with number ${me.fence}. The storage has seen ${s.storage.maxFence} already, so it refuses.`, "good");
      return say(x, `${a.who} writes${me.fence !== null ? ` with number ${me.fence}` : ""}.${safe ? "" : " But it doesn't have the lock any more. This can destroy the work of somebody else."}`, safe ? "good" : "bad");
    }
  }
}
