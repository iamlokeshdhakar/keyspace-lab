import { plural } from "@/lib/words";
/**
 * Three servers move from Redis 8.8 to 8.12. The rules: a server reads files of its own RDB version and of all
 * older ones (rdb.c), and a full sync sends such a file. After FAILOVER the old primary follows the
 * new one with a partial sync, and its other replicas stay behind it. We tried FAILOVER with three
 * servers of 7.0.15. The times are invented.
 */
export type NodeId = "node-a" | "node-b" | "node-c";
export const NODES: NodeId[] = ["node-a", "node-b", "node-c"];
export interface UpNode {
  v: "8.8" | "8.12";
  /** Whom it follows. Null for the primary. */
  of: NodeId | null;
  ok: boolean;
}
export interface UpState {
  nodes: Record<NodeId, UpNode>;
  orders: number;
  backup: number | null;
  lost: number;
  down: number;
  log: { text: string; kind: "info" | "good" | "bad" }[];
}
export type UpAction = { type: "backup" } | { type: "hiccup" } | { type: "upgrade" | "failover" | "attach" | "back"; id: NodeId } | { type: "reset" };

export const initUpgrade = (): UpState => ({
  nodes: { "node-a": { v: "8.8", of: null, ok: true }, "node-b": { v: "8.8", of: "node-a", ok: true }, "node-c": { v: "8.8", of: "node-a", ok: true } },
  orders: 1000,
  backup: null,
  lost: 0,
  down: 0,
  log: [],
});
export const primaryOf = (s: UpState) => NODES.find((n) => s.nodes[n].of === null)!;
const FILE = { "8.8": 14, "8.12": 17 };
/** Can this server read the file that the server above it would send? */
export const readable = (s: UpState, id: NodeId) => {
  const n = s.nodes[id];
  return !n.of || FILE[s.nodes[n.of].v] <= FILE[n.v];
};
export const finished = (s: UpState) => NODES.every((n) => s.nodes[n].v === "8.12" && s.nodes[n].ok && (s.nodes[n].of === null || s.nodes[n].of === primaryOf(s)));

/** A full sync of this server, and then of all servers behind it. */
function fullSync(nodes: UpState["nodes"], s: UpState, id: NodeId): UpState["nodes"] {
  const n = nodes[id];
  let next = nodes;
  if (n.of) next = { ...nodes, [id]: { ...n, ok: nodes[n.of].ok && readable({ ...s, nodes }, id) } };
  for (const c of NODES) if (next[c].of === id) next = fullSync(next, s, c);
  return next;
}
const say = (s: UpState, text: string, kind: "info" | "good" | "bad" = "info"): UpState => ({ ...s, orders: s.orders + 100, log: [...s.log, { text, kind }] });
const cut = (s: UpState) => {
  const off = NODES.filter((n) => !s.nodes[n].ok);
  return off.length ? ` Without new data: ${off.join(", ")}.` : "";
};

export function upgradeReducer(s: UpState, a: UpAction): UpState {
  switch (a.type) {
    case "reset":
      return initUpgrade();
    case "backup": {
      const v = s.nodes[primaryOf(s)].v;
      if (v === "8.12") return say(s, "This backup comes from 8.12. An 8.8 server can't read it, so it is no way back. The old backup stays.", "bad");
      return say({ ...s, backup: s.orders }, `You have a backup with ${s.orders} orders, written by 8.8.`, "good");
    }
    case "hiccup": {
      const t = { ...s, nodes: fullSync(s.nodes, s, primaryOf(s)) };
      const off = cut(t);
      return say(t, `The network was gone for a long time. All replicas need all data again.${off || " All of them can read the file that they get."}`, off ? "bad" : "good");
    }
    case "upgrade": {
      const n = s.nodes[a.id];
      const t = { ...s, down: s.down + (n.of ? 0 : 20), nodes: fullSync({ ...s.nodes, [a.id]: { ...n, v: "8.12", ok: true } }, s, a.id) };
      if (n.of) return say(t, `${a.id} stops, gets 8.12 and starts. It asks ${n.of} for all data and can read them. The clients of the primary notice nothing.`, "good");
      const off = cut(t);
      return say(t, `${a.id} is the primary. While it stops and starts, nobody can write for 20 seconds.${off ? `${off} The new primary sends a file of version 17, and 8.8 can't read it.` : ""}`, "bad");
    }
    case "failover": {
      const p = primaryOf(s);
      const nodes = { ...s.nodes, [p]: { ...s.nodes[p], of: a.id }, [a.id]: { ...s.nodes[a.id], of: null } };
      const t = { ...s, nodes };
      return say(t, `${p} stops taking writes for a moment, until ${a.id} has everything. Now ${a.id} is the primary, and no order is lost.${readable(t, p) ? "" : ` ${p} is older. It can follow for now, but it can't read a full copy.`}`, "good");
    }
    case "attach": {
      const p = primaryOf(s);
      const n = s.nodes[a.id];
      const ok = n.ok || FILE[s.nodes[p].v] <= FILE[n.v];
      const t = { ...s, nodes: { ...s.nodes, [a.id]: { ...n, of: p, ok } } };
      return say(t, `REPLICAOF: ${a.id} now follows ${p} directly.`, ok ? "good" : "bad");
    }
    case "back": {
      const n = s.nodes[a.id];
      if (n.of) {
        const t = { ...s, nodes: fullSync({ ...s.nodes, [a.id]: { ...n, v: "8.8", ok: true } }, s, a.id) };
        return say(t, t.nodes[a.id].ok ? `${a.id} starts with 8.8 and without its own file. It gets all data from ${n.of}. That was easy.` : `${a.id} starts with 8.8. But ${n.of} sends a file of version 17, and 8.8 can't read it.`, t.nodes[a.id].ok ? "good" : "bad");
      }
      if (s.backup === null) return say(s, `8.8 can't read the file of ${a.id}: "Can't handle RDB format version 17". And you have no backup. You can't go back.`, "bad");
      const lost = s.orders - s.backup;
      const t = { ...s, orders: s.backup, lost: s.lost + lost, down: s.down + 120 };
      return say({ ...t, nodes: fullSync({ ...s.nodes, [a.id]: { ...n, v: "8.8", ok: true } }, s, a.id) }, `8.8 can't read the new file, so you load the backup. ${plural(lost, "order")} ${lost === 1 ? "is" : "are"} lost, and nobody can write for 2 minutes.`, "bad");
    }
  }
}
