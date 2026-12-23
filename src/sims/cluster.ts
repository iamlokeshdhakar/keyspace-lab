/** Hash slots, redirects and failover, after cluster.h (keyHashSlot) and cluster.c (getNodeByQuery). */
export const SLOTS = 16384;

/** CRC16-CCITT (XMODEM), polynomial 0x1021, the variant in src/crc16.c. */
export function crc16(s: string): number {
  let crc = 0;
  for (const byte of new TextEncoder().encode(s)) {
    crc ^= byte << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

/** The part of the key that is hashed: what sits between the first { and the next }, if not empty. */
export function hashedPart(key: string): string {
  const s = key.indexOf("{");
  if (s === -1) return key;
  const e = key.indexOf("}", s + 1);
  return e === -1 || e === s + 1 ? key : key.slice(s + 1, e);
}
export const keySlot = (key: string) => crc16(hashedPart(key)) & (SLOTS - 1);

export interface CNode {
  id: string;
  up: boolean;
  /** Set for replicas. */
  primary: string | null;
}
export interface SlotRange {
  from: number;
  to: number;
  owner: string;
}
export interface ClusterState {
  nodes: CNode[];
  ranges: SlotRange[];
  keys: Record<string, string>;
  /** A slot being moved: the source answers ASK for keys it no longer has. */
  migrating: { slot: number; from: string; to: string; moved: string[] } | null;
  /** The client's cached view of slot owners. */
  clientMap: SlotRange[];
  fullCoverage: boolean;
  next: number;
  log: { text: string; kind: "info" | "good" | "bad" }[];
}

const letters = "ABCDEFGH";
export function evenRanges(owners: string[]): SlotRange[] {
  const n = owners.length;
  return owners.map((owner, i) => ({ owner, from: Math.round((i * SLOTS) / n), to: Math.round(((i + 1) * SLOTS) / n) - 1 }));
}
export function ownerOf(ranges: SlotRange[], slot: number): string | null {
  return ranges.find((r) => slot >= r.from && slot <= r.to)?.owner ?? null;
}
function compact(r: SlotRange[]): SlotRange[] {
  const out: SlotRange[] = [];
  for (const x of r.filter((y) => y.from <= y.to).sort((a, b) => a.from - b.from)) {
    const l = out[out.length - 1];
    if (l && l.owner === x.owner && l.to + 1 === x.from) l.to = x.to;
    else out.push({ ...x });
  }
  return out;
}
export function assign(ranges: SlotRange[], from: number, to: number, owner: string): SlotRange[] {
  const out: SlotRange[] = [{ from, to, owner }];
  for (const r of ranges) {
    if (r.to < from || r.from > to) out.push(r);
    else {
      if (r.from < from) out.push({ ...r, to: from - 1 });
      if (r.to > to) out.push({ ...r, from: to + 1 });
    }
  }
  return compact(out);
}

/** Gives every owner an equal share and moves as few slots as possible: only the slots that somebody has too many of. */
export function shareEvenly(ranges: SlotRange[], owners: string[]): SlotRange[] {
  const has = (id: string) => ranges.reduce((n, r) => n + (r.owner === id ? r.to - r.from + 1 : 0), 0);
  const order = owners.slice().sort((a, b) => has(b) - has(a));
  // 16,384 can't always be divided without a rest. The rest goes to those who have the most already.
  const share = new Map(order.map((id, i) => [id, Math.floor(SLOTS / owners.length) + (i < SLOTS % owners.length ? 1 : 0)]));
  const poor = owners.map((id) => ({ id, need: (share.get(id) as number) - has(id) })).filter((x) => x.need > 0);
  let out = ranges;
  for (const id of owners) {
    let extra = has(id) - (share.get(id) as number);
    while (extra > 0 && poor.length) {
      const r = out.find((x) => x.owner === id) as SlotRange;
      const n = Math.min(extra, poor[0].need, r.to - r.from + 1);
      out = assign(out, r.from, r.from + n - 1, poor[0].id);
      extra -= n;
      poor[0].need -= n;
      if (!poor[0].need) poor.shift();
    }
  }
  return out;
}

export function initCluster(): ClusterState {
  const ranges = evenRanges(["A", "B", "C"]);
  return {
    nodes: ["A", "B", "C"].flatMap((id) => [{ id, up: true, primary: null }, { id: `${id}1`, up: true, primary: id }]),
    ranges,
    keys: {},
    migrating: null,
    clientMap: ranges,
    fullCoverage: true,
    next: 3,
    log: [{ text: "Three primaries, A, B and C, share the 16,384 slots. Each has one replica.", kind: "info" }],
  };
}

export const primaries = (s: ClusterState) => s.nodes.filter((n) => n.primary === null);
export const slotsOf = (s: ClusterState, id: string) => s.ranges.filter((r) => r.owner === id).reduce((n, r) => n + r.to - r.from + 1, 0);

export function clusterHealth(s: ClusterState): { ok: boolean; covered: number; majority: boolean; why: string } {
  const voters = primaries(s).filter((n) => slotsOf(s, n.id) > 0);
  const upVoters = voters.filter((n) => n.up).length;
  const majority = upVoters >= Math.floor(voters.length / 2) + 1;
  const covered = s.ranges.filter((r) => s.nodes.find((n) => n.id === r.owner)?.up).reduce((n, r) => n + r.to - r.from + 1, 0);
  const ok = majority && (covered === SLOTS || !s.fullCoverage);
  return {
    ok,
    covered,
    majority,
    why: !majority ? "More than half of the primaries must be running. They are not, so the others stop answering." : covered < SLOTS ? (s.fullCoverage ? "Some slots have no running server. With cluster-require-full-coverage yes, no server in the cluster answers any more." : "Some slots have no running server. Keys in the other slots still work.") : "Every slot has a running server.",
  };
}

export interface Hop {
  node: string;
  /** As redis-cli prints it, with the letter of a server in place of its address. */
  reply: string;
  kind: "ok" | "MOVED" | "ASK" | "down";
}

/** Follows a command the way a cluster-aware client does, updating its slot map on MOVED only. */
export function route(s: ClusterState, op: "SET" | "GET", key: string, value = "1"): { state: ClusterState; hops: Hop[]; slot: number } {
  const slot = keySlot(key);
  const hops: Hop[] = [];
  let st = s;
  const h = clusterHealth(s);
  const up = (id: string | null) => !!id && !!st.nodes.find((n) => n.id === id)?.up;
  let target = ownerOf(s.clientMap, slot) ?? primaries(s)[0].id;
  if (!st.nodes.some((n) => n.id === target) || !up(target)) {
    hops.push({ node: target, reply: "connection refused", kind: "down" });
    const alt = st.nodes.find((n) => n.up);
    if (!alt) return { state: st, hops, slot };
    target = alt.id;
  }
  let asking = false;
  for (let i = 0; i < 5; i++) {
    if (!h.ok) {
      hops.push({ node: target, reply: "(error) CLUSTERDOWN The cluster is down", kind: "down" });
      return { state: st, hops, slot };
    }
    const owner = ownerOf(st.ranges, slot);
    if (!up(owner)) {
      // The table still names the dead owner, so the others send the client there.
      if (target !== owner) hops.push({ node: target, reply: `(error) MOVED ${slot} ${owner}`, kind: "MOVED" });
      hops.push({ node: owner as string, reply: "connection refused", kind: "down" });
      return { state: { ...st, clientMap: st.ranges }, hops, slot };
    }
    const m = st.migrating?.slot === slot ? st.migrating : null;
    if (target !== owner && !(m && asking && target === m.to)) {
      hops.push({ node: target, reply: `(error) MOVED ${slot} ${owner}`, kind: "MOVED" });
      st = { ...st, clientMap: st.ranges };
      target = owner as string;
      continue;
    }
    if (m && target === m.from && (m.moved.includes(key) || !(key in st.keys))) {
      hops.push({ node: target, reply: `(error) ASK ${slot} ${m.to}`, kind: "ASK" });
      target = m.to;
      asking = true;
      continue;
    }
    if (op === "SET") {
      st = { ...st, keys: { ...st.keys, [key]: value } };
      if (m && target === m.to && !m.moved.includes(key)) st = { ...st, migrating: { ...m, moved: [...m.moved, key] } };
      hops.push({ node: target, reply: "OK", kind: "ok" });
    } else hops.push({ node: target, reply: key in st.keys ? `"${st.keys[key]}"` : "(nil)", kind: "ok" });
    return { state: st, hops, slot };
  }
  return { state: st, hops, slot };
}

export type ClusterAction =
  | { type: "addNode" }
  | { type: "rebalance" }
  | { type: "startMove"; slot: number; to: string }
  | { type: "moveKey" }
  | { type: "finishMove" }
  | { type: "toggle"; id: string }
  | { type: "coverage"; on: boolean }
  | { type: "set"; state: ClusterState }
  | { type: "reset" };

export function clusterReducer(s: ClusterState, a: ClusterAction): ClusterState {
  const add = (text: string, kind: "info" | "good" | "bad" = "info") => [...s.log, { text, kind }].slice(-40);
  switch (a.type) {
    case "reset":
      return initCluster();
    case "set":
      return a.state;
    case "coverage":
      return { ...s, fullCoverage: a.on, log: add(`You changed the setting: cluster-require-full-coverage ${a.on ? "yes" : "no"}`) };
    case "addNode": {
      if (s.next >= 6) return { ...s, log: add("The lab has room for six primaries.") };
      const id = letters[s.next];
      return { ...s, next: s.next + 1, nodes: [...s.nodes, { id, up: true, primary: null }, { id: `${id}1`, up: true, primary: id }], log: add(`Server ${id} joined the cluster, with a replica. It has no slots yet, so it holds no keys.`) };
    }
    case "rebalance": {
      const ids = primaries(s).filter((n) => n.up).map((n) => n.id);
      if (ids.length < primaries(s).length) return { ...s, log: add("Start every primary again first.", "bad") };
      const before = s.ranges;
      const ranges = shareEvenly(before, ids);
      const slots = ranges.reduce((n, r) => n + r.to - r.from + 1 - before.reduce((m, b) => m + (b.owner === r.owner ? Math.max(0, Math.min(b.to, r.to) - Math.max(b.from, r.from) + 1) : 0), 0), 0);
      if (!slots) return { ...s, log: add("The slots are already shared equally. Nothing moved.") };
      const moved = Object.keys(s.keys).filter((k) => ownerOf(before, keySlot(k)) !== ownerOf(ranges, keySlot(k))).length;
      return { ...s, ranges, migrating: null, log: add(`${slots.toLocaleString("en-US")} of 16,384 slots moved to another server. ${moved} of ${Object.keys(s.keys).length} keys moved with them. The client's slot table is now out of date.`, "good") };
    }
    case "startMove": {
      const from = ownerOf(s.ranges, a.slot);
      if (!from || from === a.to) return { ...s, log: add(`Slot ${a.slot} already belongs to ${a.to}.`) };
      return { ...s, migrating: { slot: a.slot, from, to: a.to, moved: [] }, log: add(`Slot ${a.slot} begins to move from ${from} to ${a.to}. ${from} marks it as MIGRATING, and ${a.to} marks it as IMPORTING.`) };
    }
    case "moveKey": {
      const m = s.migrating;
      if (!m) return s;
      const k = Object.keys(s.keys).find((x) => keySlot(x) === m.slot && !m.moved.includes(x));
      if (!k) return { ...s, log: add(`${m.from} has no more keys in slot ${m.slot}. You can finish the move.`) };
      return { ...s, migrating: { ...m, moved: [...m.moved, k] }, log: add(`MIGRATE moved the key ${k} from ${m.from} to ${m.to}.`) };
    }
    case "finishMove": {
      const m = s.migrating;
      if (!m) return s;
      const left = Object.keys(s.keys).filter((x) => keySlot(x) === m.slot && !m.moved.includes(x));
      if (left.length) return { ...s, log: add(`${left.length} key${left.length === 1 ? " is" : "s are"} still on ${m.from}. Move ${left.length === 1 ? "it" : "them"} first.`, "bad") };
      return { ...s, migrating: null, ranges: assign(s.ranges, m.slot, m.slot, m.to), log: add(`Slot ${m.slot} now belongs to ${m.to}. The client doesn't know it yet.`, "good") };
    }
    case "toggle": {
      const n = s.nodes.find((x) => x.id === a.id);
      if (!n) return s;
      let nodes = s.nodes.map((x) => (x.id === a.id ? { ...x, up: !x.up } : x));
      let st: ClusterState = { ...s, nodes };
      if (!n.up) return { ...st, log: add(`${a.id} is running again${n.primary ? `, as a replica of ${n.primary}` : ""}.`, "good") };
      const log = add(`${a.id} stopped. The other servers notice that it doesn't answer any more.`, "bad");
      if (n.primary !== null || slotsOf(s, n.id) === 0) return { ...st, log };
      const rep = nodes.find((x) => x.primary === a.id && x.up);
      const voters = primaries(s).filter((x) => slotsOf(s, x.id) > 0);
      const votes = voters.filter((x) => x.id !== a.id && x.up).length;
      const need = Math.floor(voters.length / 2) + 1;
      if (!rep) return { ...st, log: [...log, { text: `${a.id} has no running replica that could take over. Nobody serves its ${slotsOf(s, a.id).toLocaleString("en-US")} slots.`, kind: "bad" }] };
      if (votes < need) return { ...st, log: [...log, { text: `${rep.id} asked the primaries for their votes. It got ${votes}, but with ${voters.length} primaries it needs ${need}. So it can't take over.`, kind: "bad" }] };
      nodes = nodes.map((x) => (x.id === rep.id ? { ...x, primary: null } : x.id === a.id ? { ...x, primary: rep.id } : x.primary === a.id ? { ...x, primary: rep.id } : x));
      st = { ...st, nodes, migrating: null, ranges: s.ranges.map((r) => (r.owner === a.id ? { ...r, owner: rep.id } : r)) };
      return { ...st, log: [...log, { text: `${rep.id} asked the primaries for their votes. It got ${votes}, and with ${voters.length} primaries it needed ${need}. It is now a primary and serves ${slotsOf(st, rep.id).toLocaleString("en-US")} slots.`, kind: "good" }] };
    }
  }
}
