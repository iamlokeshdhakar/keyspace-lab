/**
 * One stream with consumer groups, after t_stream.c in 8.12.2: last delivered ID, pending entries
 * list (PEL), lag, claiming, XNACK, XACKDEL and idempotent XADD. IDs are "<n>-0" to stay readable.
 */
export interface Entry {
  id: number;
  order: string;
  /** Processing it always fails. */
  poison: boolean;
}
/** A pending entry (streamNACK). */
export interface Pending {
  id: number;
  /** null after XNACK: nobody owns it. */
  consumer: string | null;
  /** Last delivery time in ms. XNACK sets 0. */
  at: number;
  count: number;
}
export interface Consumer {
  name: string;
  up: boolean;
}
export interface Group {
  name: string;
  lastId: number;
  /** null when deletions made the count unknowable (SCG_INVALID_ENTRIES_READ). */
  entriesRead: number | null;
  /** In the order of the time list: released entries first, then oldest delivery first. */
  pel: Pending[];
  consumers: Consumer[];
}
export type Line = { at: number; text: string; kind: "info" | "good" | "bad" };
export interface StreamState {
  now: number;
  entries: Entry[];
  lastId: number;
  added: number;
  maxDeleted: number;
  groups: Group[];
  /** Idempotent IDs the stream remembers, for its one producer (IDMP). */
  iids: { iid: string; id: number; at: number }[];
  nextOrder: number;
  /** How often each order was charged: the side effect in the outside world. */
  charges: Record<string, number>;
  /** Orders the consumers wrote down as done, together with the charge. */
  done: string[];
  remember: boolean;
  dead: string[];
  log: Line[];
}

export const NEVER = Number.MAX_SAFE_INTEGER; // stands for LLONG_MAX
export const IDMP_MS = 100_000; // stream-idmp-duration, 100 seconds
export const idText = (n: number) => `${n}-0`;
const group = (name: string, consumers: string[]): Group => ({ name, lastId: 0, entriesRead: 0, pel: [], consumers: consumers.map((c) => ({ name: c, up: true })) });

export function initStreams(groups: [string, string[]][] = [["billing", ["ana", "ben"]]], orders = 0): StreamState {
  let s: StreamState = { now: 1000, entries: [], lastId: 0, added: 0, maxDeleted: 0, groups: groups.map(([n, c]) => group(n, c)), iids: [], nextOrder: 1, charges: {}, done: [], remember: false, dead: [], log: [] };
  for (let i = 0; i < orders; i++) s = streamsReducer(s, { type: "add" });
  return { ...s, log: [] };
}

export type StreamAction =
  | { type: "add"; poison?: boolean }
  /** The producer lost the reply and sends the last order again. */
  | { type: "resend"; idmp: boolean }
  | { type: "read"; group: string; consumer: string; count?: number; claim?: number }
  | { type: "work"; group: string; consumer: string; outcome: "ack" | "crash-before-ack" }
  | { type: "ackdel"; group: string; consumer: string; mode: "KEEPREF" | "ACKED" }
  | { type: "trim"; keep: number }
  | { type: "nack"; group: string; consumer: string; mode: "SILENT" | "FAIL" | "FATAL" }
  | { type: "autoclaim"; group: string; consumer: string; minIdle: number }
  | { type: "bury"; group: string; consumer: string; after: number }
  | { type: "toggle"; group: string; consumer: string }
  | { type: "tick"; ms: number }
  | { type: "remember"; on: boolean }
  | { type: "reset"; to: StreamState };

const time = (p: Pending) => p.at;
/** Back into the time list: released ones stay in front, first in first out. */
const byTime = (pel: Pending[]) => [...pel.filter((p) => p.consumer === null), ...pel.filter((p) => p.consumer !== null).sort((a, b) => time(a) - time(b))];

/** Entries of the group that this consumer holds. */
export const pendingOf = (g: Group, consumer: string) => g.pel.filter((p) => p.consumer === consumer).sort((a, b) => a.id - b.id);

/** streamRangeHasTombstones, from this ID to the end. */
const tombstonesAfter = (s: StreamState, id: number) => s.entries.length > 0 && s.maxDeleted > 0 && id <= s.maxDeleted;
/** streamEstimateDistanceFromFirstEverEntry: how many entries were ever added up to this ID, if that can be known. */
function countUpTo(s: StreamState, id: number): number | null {
  if (!s.added) return 0;
  if (!s.entries.length && id <= s.lastId) return s.added;
  if (id !== 0 && id < s.maxDeleted) return null;
  if (id === s.lastId) return s.added;
  if (id > s.lastId) return null;
  const first = s.entries[0].id;
  if (s.maxDeleted === 0 || s.maxDeleted < first) {
    if (id < first) return s.added - s.entries.length;
    if (id === first) return s.added - s.entries.length + 1;
  }
  return null;
}
/** streamReplyWithCGLag: entries still to be delivered, or null when deletions make it unknowable. */
export function lagOf(s: StreamState, g: Group): number | null {
  if (!s.added || !s.entries.length) return 0;
  const first = s.entries[0].id;
  if (g.lastId < first && s.maxDeleted < first) return s.entries.length;
  if (g.entriesRead !== null && !tombstonesAfter(s, g.lastId)) return s.added - g.entriesRead;
  const n = countUpTo(s, g.lastId);
  return n === null ? null : s.added - n;
}

export function streamsReducer(s: StreamState, a: StreamAction): StreamState {
  const say = (text: string, kind: Line["kind"] = "info") => ({ log: [...s.log, { at: s.now, text, kind }].slice(-60) });
  const withGroup = (name: string, f: (g: Group) => Group) => s.groups.map((g) => (g.name === name ? f(g) : g));
  const g = "group" in a ? (s.groups.find((x) => x.name === a.group) as Group) : (undefined as unknown as Group);
  const who = "consumer" in a ? a.consumer : "";
  if (g && a.type !== "toggle" && !g.consumers.find((c) => c.name === who)?.up) return s;
  switch (a.type) {
    case "reset":
      return a.to;
    case "tick":
      return { ...s, now: s.now + a.ms, iids: s.iids.filter((i) => s.now + a.ms - i.at < IDMP_MS) };
    case "remember":
      return { ...s, remember: a.on };
    case "toggle": {
      const up = !g.consumers.find((c) => c.name === who)?.up;
      return { ...s, groups: withGroup(a.group, (x) => ({ ...x, consumers: x.consumers.map((c) => (c.name === who ? { ...c, up } : c)) })), ...say(up ? `${who} is back.` : `${who} crashed. What it was working on stays in the pending list.`, up ? "good" : "bad") };
    }
    case "add": {
      const id = s.lastId + 1;
      const order = `order ${s.nextOrder}`;
      return { ...s, entries: [...s.entries, { id, order, poison: !!a.poison }], lastId: id, added: s.added + 1, nextOrder: s.nextOrder + 1, iids: [...s.iids, { iid: order, id, at: s.now }], ...say(`XADD: ${order} is entry ${idText(id)}.`) };
    }
    case "resend": {
      const last = s.nextOrder - 1;
      if (last < 1) return s;
      const order = `order ${last}`;
      const seen = s.iids.find((i) => i.iid === order);
      if (a.idmp && seen) return { ...s, ...say(`XADD with IDMP: this ID was seen before, so the reply is ${idText(seen.id)} and nothing was added.`, "good") };
      const id = s.lastId + 1;
      return { ...s, entries: [...s.entries, { id, order, poison: false }], lastId: id, added: s.added + 1, ...(a.idmp ? { iids: [...s.iids, { iid: order, id, at: s.now }] } : {}), ...say(`XADD again: ${order} is in the stream a second time, as ${idText(id)}.`, "bad") };
    }
    case "read": {
      const max = a.count ?? 1;
      let pel = g.pel;
      const got: string[] = [];
      if (a.claim !== undefined)
        for (const p of g.pel) {
          // The list is ordered by time, so the first entry that is too fresh ends the walk. A released one has time 0: idle since 1970.
          if ((p.consumer !== null && s.now - p.at < a.claim) || got.length >= max) break;
          pel = pel.map((x) => (x.id === p.id ? { ...x, consumer: who, at: s.now, count: Math.min(NEVER, x.count + 1) } : x));
          got.push(`${idText(p.id)} (claimed)`);
        }
      const fresh = s.entries.filter((e) => e.id > g.lastId).slice(0, max - got.length);
      pel = [...pel, ...fresh.map((e) => ({ id: e.id, consumer: who, at: s.now, count: 1 }))];
      got.push(...fresh.map((e) => idText(e.id)));
      let { lastId, entriesRead } = g;
      for (const e of fresh) {
        const plain = entriesRead !== null && lastId >= s.entries[0].id && !tombstonesAfter(s, lastId);
        entriesRead = plain ? (entriesRead as number) + 1 : countUpTo(s, e.id);
        lastId = e.id;
      }
      return { ...s, groups: withGroup(a.group, (x) => ({ ...x, lastId, entriesRead, pel: byTime(pel) })), ...say(got.length ? `XREADGROUP ${a.group} ${who}: got ${got.join(", ")}.` : `XREADGROUP ${a.group} ${who}: nothing new.`) };
    }
    case "work": {
      const mine = pendingOf(g, who)[0];
      const e = mine && s.entries.find((x) => x.id === mine.id);
      if (!mine) return { ...s, ...say(`${who} has nothing to work on.`) };
      if (!e) return { ...s, groups: withGroup(a.group, (x) => ({ ...x, pel: x.pel.filter((p) => p.id !== mine.id) })), ...say(`${idText(mine.id)} is no longer in the stream. The answer for its fields was nil, so ${who} can't do the work. Sent XACK.`, "bad") };
      if (e.poison) return { ...s, ...say(`${who} failed on ${idText(e.id)}: ${e.order} is broken. No XACK, so it stays pending.`, "bad") };
      const skip = s.remember && s.done.includes(e.order);
      const next = {
        ...s,
        charges: skip ? s.charges : { ...s.charges, [e.order]: (s.charges[e.order] ?? 0) + 1 },
        done: skip || !s.remember ? s.done : [...s.done, e.order],
      };
      const did = skip ? `${e.order} was already done, so ${who} skipped the charge` : `${who} charged ${e.order}`;
      if (a.outcome === "ack") return { ...next, groups: withGroup(a.group, (x) => ({ ...x, pel: x.pel.filter((p) => p.id !== e.id) })), ...say(`${did} and sent XACK ${idText(e.id)}.`, "good") };
      return { ...next, groups: withGroup(a.group, (x) => ({ ...x, consumers: x.consumers.map((c) => (c.name === who ? { ...c, up: false } : c)) })), ...say(`${did}, then crashed before XACK. The entry is still pending.`, "bad") };
    }
    case "ackdel": {
      const mine = pendingOf(g, who)[0];
      if (!mine) return { ...s, ...say(`${who} holds nothing to acknowledge.`) };
      const groups = withGroup(a.group, (x) => ({ ...x, pel: x.pel.filter((p) => p.id !== mine.id) }));
      // Referenced: pending in some group, or not yet delivered to one (streamEntryIsReferenced).
      const wanted = groups.some((x) => x.lastId < mine.id || x.pel.some((p) => p.id === mine.id));
      if (a.mode === "ACKED" && wanted) return { ...s, groups, ...say(`XACKDEL ACKED ${idText(mine.id)}: 2. Acknowledged, but another group still needs it, so it stays.`) };
      return { ...s, groups, entries: s.entries.filter((e) => e.id !== mine.id), maxDeleted: Math.max(s.maxDeleted, mine.id), ...say(`XACKDEL ${a.mode} ${idText(mine.id)}: 1. Acknowledged and removed from the stream.`, "good") };
    }
    case "trim": {
      // XTRIM MAXLEN without ~ and with KEEPREF, the default: pending entries aren't spared.
      const cut = s.entries.slice(0, Math.max(0, s.entries.length - a.keep));
      if (!cut.length) return { ...s, ...say(`XTRIM MAXLEN ${a.keep}: 0. The stream was short enough.`) };
      const unread = s.groups.filter((x) => cut.some((e) => e.id > x.lastId)).map((x) => x.name);
      const open = s.groups.filter((x) => cut.some((e) => x.pel.some((p) => p.id === e.id))).map((x) => x.name);
      const lost = [unread.length ? `Nobody in ${unread.join(" and ")} has read all of them.` : "", open.length ? `Some were still pending in ${open.join(" and ")}.` : ""].filter(Boolean).join(" ");
      return { ...s, entries: s.entries.slice(cut.length), ...say(`XTRIM MAXLEN ${a.keep}: ${cut.length}. Removed ${cut.map((e) => idText(e.id)).join(", ")}.${lost ? ` ${lost}` : ""}`, lost ? "bad" : "good") };
    }
    case "nack": {
      const mine = pendingOf(g, who)[0];
      if (!mine) return { ...s, ...say(`${who} holds nothing to release.`) };
      const count = a.mode === "SILENT" ? Math.max(0, mine.count - 1) : a.mode === "FATAL" ? NEVER : mine.count;
      const freed: Pending = { id: mine.id, consumer: null, at: 0, count };
      const rest = g.pel.filter((p) => p.id !== mine.id);
      return { ...s, groups: withGroup(a.group, (x) => ({ ...x, pel: byTime([...rest, freed]) })), ...say(`XNACK ${a.mode} ${idText(mine.id)}: given back. Anybody may take it now, without waiting.`) };
    }
    case "autoclaim": {
      // Walks the PEL in ID order, not in time order.
      const got: number[] = [];
      const gone: number[] = [];
      const pel: Pending[] = [];
      for (const p of [...g.pel].sort((x, y) => x.id - y.id)) {
        if (!s.entries.some((e) => e.id === p.id)) gone.push(p.id);
        else if (p.consumer !== null && s.now - p.at < a.minIdle) pel.push(p);
        else {
          got.push(p.id);
          pel.push({ ...p, consumer: who, at: s.now, count: Math.min(NEVER, p.count + 1) });
        }
      }
      return { ...s, groups: withGroup(a.group, (x) => ({ ...x, pel: byTime(pel) })), ...say(got.length ? `XAUTOCLAIM by ${who}: took over ${got.map(idText).join(", ")}.` : `XAUTOCLAIM by ${who}: nothing has been pending for ${a.minIdle / 1000} s.`, got.length ? "good" : "info") };
    }
    case "bury": {
      const bad = pendingOf(g, who).find((p) => p.count > a.after);
      const e = bad && s.entries.find((x) => x.id === bad.id);
      if (!bad || !e) return { ...s, ...say(`${who} holds nothing that was delivered more than ${a.after} times.`) };
      return { ...s, dead: [...s.dead, e.order], groups: withGroup(a.group, (x) => ({ ...x, pel: x.pel.filter((p) => p.id !== bad.id) })), ...say(`${who} copied ${e.order} into a stream for broken orders and sent XACK. The group can go on.`, "good") };
    }
  }
}
