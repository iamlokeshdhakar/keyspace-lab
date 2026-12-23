/**
 * Blocking pops and client-side caching.
 * Blocking follows blockForKeys, handleClientsBlockedOnKeys and handleClientsBlockedOnKey in
 * blocked.c: clients wait in a FIFO list per key, are served after the command that filled the
 * key has finished, and time out from beforeSleep. Tracking follows trackingRememberKeys,
 * trackingInvalidateKey and trackingLimitUsedSlots in tracking.c.
 */

/* --------------------------------------------------------------- blocking */

export interface BClient { id: string; state: "idle" | "blocked"; deadline: number; reply: string | null }
export interface BlockState { t: number; list: string[]; clients: BClient[]; queue: string[]; next: number; log: { at: number; text: string; kind: "info" | "good" | "bad" }[] }

export const initBlock = (): BlockState => ({
  t: 0, list: [], next: 1, queue: [],
  clients: ["worker-1", "worker-2", "worker-3"].map((id) => ({ id, state: "idle" as const, deadline: 0, reply: null })),
  log: [{ at: 0, text: "There are three workers and an empty list with the name jobs.", kind: "info" }],
});

export type BlockAction =
  | { type: "blpop"; id: string; timeout: number }
  | { type: "rpush"; n: number }
  | { type: "multi" }
  | { type: "tick" }
  | { type: "reset" };

/** Serve waiting clients in the order they blocked, while the list has elements. */
function serve(s: BlockState): BlockState {
  let { list, queue, clients, log } = s;
  for (const id of [...queue]) {
    if (!list.length) break;
    const [head, ...rest] = list;
    list = rest;
    queue = queue.filter((q) => q !== id);
    clients = clients.map((c) => (c.id === id ? { ...c, state: "idle", reply: `1) "jobs" 2) "${head}"` } : c));
    log = [...log, { at: s.t, text: `${id} waited longest and gets ${head}.`, kind: "good" as const }];
  }
  return { ...s, list, queue, clients, log: log.slice(-40) };
}

export function blockReducer(s: BlockState, a: BlockAction): BlockState {
  const say = (text: string, kind: "info" | "good" | "bad" = "info") => [...s.log, { at: s.t, text, kind }].slice(-40);
  switch (a.type) {
    case "reset":
      return initBlock();
    case "blpop": {
      const c = s.clients.find((x) => x.id === a.id)!;
      if (c.state === "blocked") return s;
      if (s.list.length) {
        const [head, ...rest] = s.list;
        return { ...s, list: rest, clients: s.clients.map((x) => (x.id === a.id ? { ...x, reply: `1) "jobs" 2) "${head}"` } : x)), log: say(`${a.id}: BLPOP finds ${head} at once, so it doesn't wait.`, "good") };
      }
      return {
        ...s,
        queue: [...s.queue, a.id],
        clients: s.clients.map((x) => (x.id === a.id ? { ...x, state: "blocked", deadline: a.timeout ? s.t + a.timeout : 0, reply: null } : x)),
        log: say(`${a.id}: BLPOP jobs ${a.timeout}. The list is empty, so it waits as number ${s.queue.length + 1}${a.timeout ? "" : ", without an end"}.`),
      };
    }
    case "rpush": {
      const items = Array.from({ length: a.n }, (_, i) => `job:${s.next + i}`);
      const n = { ...s, list: [...s.list, ...items], next: s.next + a.n, log: say(`RPUSH jobs ${items.join(" ")}.`) };
      return serve(n);
    }
    case "multi": {
      // Inside the transaction the element is pushed and popped again before anyone is served.
      const item = `job:${s.next}`;
      return { ...s, next: s.next + 1, log: say(`A transaction added ${item} and took it out again. Redis looks at the waiting workers only after EXEC. The list is empty then, so nobody gets a job.`, "bad") };
    }
    case "tick": {
      const t = s.t + 1;
      const late = s.clients.filter((c) => c.state === "blocked" && c.deadline && c.deadline <= t).map((c) => c.id);
      let log = s.log;
      if (late.length) log = [...log, { at: t, text: `The time of ${late.join(" and ")} is over. The answer is (nil).`, kind: "bad" as const }];
      return {
        ...s, t, log: log.slice(-40),
        queue: s.queue.filter((q) => !late.includes(q)),
        clients: s.clients.map((c) => (late.includes(c.id) ? { ...c, state: "idle", reply: "(nil)" } : c)),
      };
    }
  }
}

/* ---------------------------------------------------------------- tracking */

export interface TrackOpts { bcast: boolean; noloop: boolean; optin: boolean; maxKeys: number }
export interface TrackState {
  values: Record<string, number>;
  /** app-1's local copies. */
  cache: Record<string, number>;
  /** The server's tracking table: key → client names, in insertion order. Empty in BCAST mode. */
  table: [string, string[]][];
  caching: boolean;
  invalidations: number;
  serverReads: number;
  localHits: number;
  log: { text: string; kind: "info" | "good" | "bad" }[];
}

export const TRACK_KEYS = ["user:1", "user:2", "user:3", "cart:1"];
export const initTrack = (): TrackState => ({ values: Object.fromEntries(TRACK_KEYS.map((k) => [k, 1])), cache: {}, table: [], caching: false, invalidations: 0, serverReads: 0, localHits: 0, log: [] });

export type TrackAction = { type: "read"; key: string } | { type: "write"; key: string; by: "app-1" | "app-2" } | { type: "caching" } | { type: "reset" };

function invalidate(s: TrackState, key: string, by: string | null, o: TrackOpts, why: string): TrackState {
  const entry = s.table.find(([k]) => k === key);
  const targets = o.bcast ? (key.startsWith("user:") ? ["app-1"] : []) : (entry?.[1] ?? []);
  const table = s.table.filter(([k]) => k !== key);
  if (!targets.length) return { ...s, table };
  if (o.noloop && by === "app-1") return { ...s, table, log: [...s.log, { text: `app-1 made this change itself, so NOLOOP means: no message.${o.bcast ? "" : ` And Redis forgets that app-1 has ${key}.`}`, kind: "info" as const }] };
  const cache = { ...s.cache };
  delete cache[key];
  return { ...s, table, cache, invalidations: s.invalidations + 1, log: [...s.log, { text: `Redis tells app-1 that ${key} is out of date, because ${why}. app-1 deletes its copy.`, kind: "good" as const }] };
}

export function trackReducer(s: TrackState, a: TrackAction, o: TrackOpts): TrackState {
  const say = (x: TrackState, text: string, kind: "info" | "good" | "bad" = "info") => ({ ...x, log: [...x.log, { text, kind }].slice(-30) });
  switch (a.type) {
    case "reset":
      return initTrack();
    case "caching":
      return say({ ...s, caching: true }, "app-1 sent CLIENT CACHING YES. Redis notes only the next read.");
    case "read": {
      if (a.key in s.cache) return say({ ...s, localHits: s.localHits + 1 }, `app-1 reads ${a.key} from its own memory. Redis notices nothing of it.`, "good");
      const tracked = !o.bcast && (!o.optin || s.caching);
      let n: TrackState = { ...s, caching: false, serverReads: s.serverReads + 1 };
      const cacheable = o.bcast ? a.key.startsWith("user:") : tracked;
      if (cacheable) n.cache = { ...n.cache, [a.key]: s.values[a.key] };
      if (tracked && !n.table.some(([k]) => k === a.key)) n.table = [...n.table, [a.key, ["app-1"]]];
      n = say(n, `app-1 asks Redis for ${a.key} and gets version ${s.values[a.key]}. ${o.bcast ? (cacheable ? "The name begins with user:, so app-1 keeps a copy. Redis notes nothing." : "The name does not begin with user:, so app-1 keeps no copy.") : tracked ? "app-1 keeps a copy, and Redis notes that." : "Without CACHING YES, Redis notes nothing and app-1 keeps no copy."}`);
      // Over the limit, the server forgets keys and invalidates them as if they had changed.
      while (n.table.length > o.maxKeys) n = invalidate(n, n.table[0][0], null, o, "its list of notes is full");
      return n;
    }
    case "write": {
      const v = s.values[a.key] + 1;
      const n = invalidate(say({ ...s, values: { ...s.values, [a.key]: v } }, `${a.by} changes ${a.key} to version ${v}.`), a.key, a.by, o, `${a.by} changed it`);
      // With NOLOOP the writer is expected to keep its own write in its cache.
      if (a.by === "app-1" && o.noloop && (!o.bcast || a.key.startsWith("user:"))) return say({ ...n, cache: { ...n.cache, [a.key]: v } }, `app-1 keeps version ${v} of ${a.key} as its copy.`);
      return n;
    }
  }
}

/** Keys app-1 holds that no longer match the server. Always zero unless something went wrong. */
export const staleKeys = (s: TrackState) => Object.keys(s.cache).filter((k) => s.cache[k] !== s.values[k]);

/** The race from the client-side caching reference: a read, and a change landing while its reply is on the wire. */
export function race(connections: 1 | 2, placeholder: boolean): { events: string[]; stale: boolean } {
  const ev: string[] = [];
  ev.push(placeholder ? "app-1 writes a note into its own cache: \"foo is on its way\". Then it sends GET foo." : "app-1 sends GET foo.");
  ev.push("Redis sends the answer v1. At once after that, app-2 changes foo to v2, and Redis sends the message \"foo is out of date\".");
  if (connections === 1) {
    ev.push("Both go over the same connection, so they arrive in the right order. app-1 keeps v1, and a moment later the message deletes it.");
    return { events: ev, stale: false };
  }
  ev.push("The message has a connection of its own, and it arrives first.");
  ev.push(placeholder ? "It deletes the note. When v1 arrives, there is no note any more. So app-1 uses v1 once, but keeps no copy." : "There is no copy yet, so nothing is deleted. Then v1 arrives, and app-1 keeps it. No other message will come.");
  return { events: ev, stale: !placeholder };
}
