/**
 * The stream itself, after t_stream.c: a radix tree whose keys are 128-bit IDs and whose values are
 * listpacks. Each listpack starts with a master entry, and later entries are stored relative to it.
 */
import { lpEntry, sizeClass } from "../sizes";

export interface StreamId {
  ms: bigint;
  seq: bigint;
}
export const U64_MAX = 18446744073709551615n;
export const ZERO: StreamId = { ms: 0n, seq: 0n };
export const MAX_ID: StreamId = { ms: U64_MAX, seq: U64_MAX };
export const idText = (i: StreamId) => `${i.ms}-${i.seq}`;
export const cmpId = (a: StreamId, b: StreamId) => (a.ms < b.ms ? -1 : a.ms > b.ms ? 1 : a.seq < b.seq ? -1 : a.seq > b.seq ? 1 : 0);
/** streamIncrID and streamDecrID. null when there is no next or previous ID. */
export const nextId = (i: StreamId): StreamId | null => (i.seq < U64_MAX ? { ms: i.ms, seq: i.seq + 1n } : i.ms < U64_MAX ? { ms: i.ms + 1n, seq: 0n } : null);
export const prevId = (i: StreamId): StreamId | null => (i.seq > 0n ? { ms: i.ms, seq: i.seq - 1n } : i.ms > 0n ? { ms: i.ms - 1n, seq: U64_MAX } : null);

export interface StreamEntry {
  id: StreamId;
  /** Field, value, field, value. */
  pairs: string[];
  /** STREAM_ITEM_FLAG_SAMEFIELDS: the names are left out because the master entry has them. */
  same: boolean;
  deleted: boolean;
}
export interface StreamNode {
  /** The radix tree key, and the base of every ID in the node. */
  master: StreamId;
  fields: string[];
  entries: StreamEntry[];
  /** Full nodes are shrunk to fit. The tail keeps its 4 KB preallocation. */
  sealed: boolean;
}
export interface Nack {
  id: StreamId;
  consumer: string | null;
  time: number;
  count: number;
}
export interface StreamConsumer {
  name: string;
  seen: number;
  active: number;
}
export interface StreamGroup {
  name: string;
  last: StreamId;
  /** -1 when Redis can't tell how many entries the group has read. */
  read: number;
  pel: Nack[];
  consumers: StreamConsumer[];
}
export interface StreamVal {
  type: "stream";
  enc: "stream";
  nodes: StreamNode[];
  length: number;
  last: StreamId;
  first: StreamId;
  maxDeleted: StreamId;
  added: number;
  groups: StreamGroup[];
}
export const newStream = (): StreamVal => ({ type: "stream", enc: "stream", nodes: [], length: 0, last: ZERO, first: ZERO, maxDeleted: ZERO, added: 0, groups: [] });

export const live = (n: StreamNode) => n.entries.reduce((k, e) => k + (e.deleted ? 0 : 1), 0);

/** The listpack elements of one entry, in order. */
export function entryElements(n: StreamNode, e: StreamEntry): string[] {
  const nf = e.pairs.length / 2;
  const body = e.same ? e.pairs.filter((_, i) => i % 2 === 1) : [String(nf), ...e.pairs];
  const flags = (e.deleted ? 1 : 0) | (e.same ? 2 : 0);
  return [String(flags), String(e.id.ms - n.master.ms), String(e.id.seq - n.master.seq), ...body, String(e.same ? nf + 3 : 2 * nf + 4)];
}
export const masterElements = (n: StreamNode): string[] => {
  const alive = live(n);
  return [String(alive), String(n.entries.length - alive), String(n.fields.length), ...n.fields, "0"];
};
const sum = (items: string[]) => items.reduce((k, s) => k + lpEntry(s).total, 0);
export const entryBytes = (n: StreamNode, e: StreamEntry) => sum(entryElements(n, e));
/** Header, master entry, entries and end byte. Tombstones count: their bytes are still there. */
export const nodeBytes = (n: StreamNode) => 7 + sum(masterElements(n)) + n.entries.reduce((k, e) => k + entryBytes(n, e), 0);

export interface NodeLimits {
  maxBytes: number;
  maxEntries: number;
}
/** streamAppendItem. The ID has been checked by the caller. */
export function append(s: StreamVal, id: StreamId, pairs: string[], lim: NodeLimits): { node: StreamNode; opened: "first" | "bytes" | "entries" | null; same: boolean } {
  const payload = pairs.reduce((n, p) => n + p.length, 0);
  let node: StreamNode | undefined = s.nodes[s.nodes.length - 1];
  let opened: "first" | "bytes" | "entries" | null = node ? null : "first";
  if (node) {
    if (nodeBytes(node) + payload >= (lim.maxBytes || Infinity)) opened = "bytes";
    else if (lim.maxEntries && node.entries.length >= lim.maxEntries) opened = "entries";
    if (opened) node.sealed = true;
  }
  const names = pairs.filter((_, i) => i % 2 === 0);
  if (opened || !node) {
    node = { master: id, fields: names, entries: [], sealed: false };
    s.nodes.push(node);
  }
  const fields = node.fields;
  const same = names.length === fields.length && names.every((f, i) => f === fields[i]);
  node.entries.push({ id, pairs, same, deleted: false });
  s.length++;
  s.added++;
  s.last = id;
  if (s.length === 1) s.first = id;
  return { node, opened, same };
}

/** Live entries between two IDs, both included. */
export function* walk(s: StreamVal, start: StreamId = ZERO, end: StreamId = MAX_ID, rev = false): Generator<StreamEntry> {
  const nodes = rev ? s.nodes.slice().reverse() : s.nodes.slice();
  for (const n of nodes) {
    if (cmpId(n.master, end) > 0 || cmpId(n.entries[n.entries.length - 1].id, start) < 0) continue;
    for (const e of rev ? n.entries.slice().reverse() : n.entries) if (!e.deleted && cmpId(e.id, start) >= 0 && cmpId(e.id, end) <= 0) yield e;
  }
}
export const find = (s: StreamVal, id: StreamId): StreamEntry | undefined => walk(s, id, id).next().value ?? undefined;
export const lastLive = (s: StreamVal): StreamId => (walk(s, ZERO, MAX_ID, true).next().value as StreamEntry | undefined)?.id ?? ZERO;
const refreshFirst = (s: StreamVal) => {
  s.first = s.length ? ((walk(s).next().value as StreamEntry | undefined)?.id ?? MAX_ID) : ZERO;
};

/** XDEL. An entry becomes a tombstone, and a node goes only when its last live entry does. */
export function remove(s: StreamVal, ids: StreamId[]): { deleted: number; nodesFreed: number } {
  let deleted = 0;
  let nodesFreed = 0;
  let first = false;
  for (const id of ids) {
    const node = s.nodes.find((n) => cmpId(n.master, id) <= 0 && cmpId(n.entries[n.entries.length - 1].id, id) >= 0);
    const e = node?.entries.find((x) => !x.deleted && cmpId(x.id, id) === 0);
    if (!node || !e) continue;
    e.deleted = true;
    if (live(node) === 0) {
      s.nodes = s.nodes.filter((n) => n !== node);
      nodesFreed++;
    }
    s.length--;
    deleted++;
    if (cmpId(id, s.first) === 0) first = true;
    if (cmpId(id, s.maxDeleted) > 0) s.maxDeleted = id;
  }
  if (deleted && (first || !s.length)) refreshFirst(s);
  return { deleted, nodesFreed };
}

export type Trim = ({ by: "MAXLEN"; maxlen: number } | { by: "MINID"; minid: StreamId }) & { approx: boolean; limit: number };
/** streamTrim. Whole nodes first. Only an exact trim then marks entries inside the next one. */
export function trim(s: StreamVal, t: Trim, old = false): { deleted: number; nodesFreed: number; marked: number } {
  let deleted = 0;
  let nodesFreed = 0;
  let marked = 0;
  let at = 0;
  while (at < s.nodes.length) {
    const n = s.nodes[at];
    if (t.by === "MAXLEN" && s.length <= t.maxlen) break;
    const entries = live(n);
    if (t.limit && deleted + entries > t.limit) break;
    const whole = t.by === "MAXLEN" ? s.length - entries >= t.maxlen : cmpId(n.entries[n.entries.length - 1].id, t.minid) < 0;
    if (whole) {
      s.nodes.splice(at, 1);
      s.length -= entries;
      deleted += entries;
      nodesFreed++;
      continue;
    }
    if (t.approx) break;
    let here = 0;
    let stop = false;
    for (const e of n.entries) {
      stop = t.by === "MAXLEN" ? s.length <= t.maxlen : cmpId(e.id, t.minid) >= 0;
      if (stop) break;
      if (e.deleted) continue;
      e.deleted = true;
      s.length--;
      here++;
    }
    deleted += here;
    marked += here;
    // Newer servers also free a node that this emptied. Redis 7.0 left it in the tree.
    if (!old && here === entries) {
      s.nodes.splice(at, 1);
      nodesFreed++;
      continue;
    }
    if (old || stop) break;
    at++;
  }
  if (s.length === 0) s.first = ZERO;
  else if (deleted) refreshFirst(s);
  return { deleted, nodesFreed, marked };
}

/* ------------------------------------------------------- the radix tree */

const key128 = (i: StreamId) => i.ms.toString(16).padStart(16, "0") + i.seq.toString(16).padStart(16, "0");
/**
 * Sizes of the tree nodes over the 16-byte keys. A run of bytes that all keys share is one compressed node.
 * Since keys have a fixed length, Redis 8.12 stores the listpack pointer in the parent, without a leaf node.
 */
export function raxNodes(s: StreamVal): number[] {
  if (!s.nodes.length) return [8];
  const out: number[] = [];
  const size = (chars: number, kids: number) => 4 + chars + ((8 - ((chars + 4) % 8)) & 7) + 8 * kids;
  const go = (keys: string[], at: number): void => {
    if (at === 32) return;
    let n = at;
    while (n < 32 && keys.every((k) => k.slice(n, n + 2) === keys[0].slice(n, n + 2))) n += 2;
    if (n > at) {
      out.push(size((n - at) / 2, 1));
      return go(keys, n);
    }
    const by = new Map<string, string[]>();
    for (const k of keys) by.set(k.slice(at, at + 2), [...(by.get(k.slice(at, at + 2)) ?? []), k]);
    out.push(size(by.size, by.size));
    for (const ks of by.values()) go(ks, at + 2);
  };
  go(s.nodes.map((n) => key128(n.master)), 0);
  return out;
}

/** Allocations behind a stream, struct by struct (8.12, 64-bit). */
export function streamParts(s: StreamVal): { label: string; requested: number; allocated: number }[] {
  const part = (label: string, requested: number) => ({ label, requested, allocated: sizeClass(requested) });
  return [
    part("Stream header", 160),
    part("Radix tree header", 40),
    ...raxNodes(s).map((n) => part("Radix tree node", n)),
    ...s.nodes.map((n) => part(n.sealed ? "Listpack" : "Listpack (tail, 4 KB reserved)", n.sealed ? nodeBytes(n) : Math.max(4096, nodeBytes(n)))),
    ...s.groups.flatMap((g) => [part("Consumer group", 64), ...g.consumers.map(() => part("Consumer", 32)), ...g.pel.map(() => part("Pending entry", 64))]),
  ];
}
