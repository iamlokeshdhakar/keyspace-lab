/**
 * The same members in both structures: the skip list with its hash table (releases up to 8.10) and
 * the B+ tree (8.12). Counts how many separate allocations an operation reads, which is the most
 * places in memory it has to jump to. Small fixed headers are left out on both sides.
 */
import { MiniRedis, type ZsetVal } from "@/engine/redis";
import type { SkipNode, TraceHop } from "@/engine/skiplist";
import { makeRng } from "@/engine/util";
import type { ZNode } from "@/engine/zbtree";
import { plural } from "@/lib/words";

export type Order = "random" | "sorted";
export interface Compared {
  reads: { op: string; skip: number; tree: number }[];
  skipBytes: number;
  treeBytes: number;
  skipBlocks: number;
  treeBlocks: number;
  /** Members held, as a percentage of what the leaves could hold. */
  fill: number;
}

const SAMPLES = 40;

function store(members: { ele: string; score: number }[], skiplist: boolean) {
  const r = new MiniRedis({ skiplist, now: () => 0, config: { "zset-max-listpack-entries": "0" } });
  for (const m of members) r.call(["ZADD", "z", String(m.score), m.ele]);
  const kv = r.db.get("z");
  if (!kv) throw new Error("no sorted set");
  return { r, kv, z: kv.value as ZsetVal };
}

export function compareStores(n: number, order: Order, want: number): Compared {
  const rng = makeRng(n);
  const members = Array.from({ length: n }, (_, i) => ({ ele: `player:${i}`, score: 1000 + i * 7 }));
  if (order === "random")
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [members[i], members[j]] = [members[j], members[i]];
    }
  const old = store(members, true);
  const now = store(members, false);
  if (old.z.enc !== "skiplist" || now.z.enc !== "btree") throw new Error("unexpected encoding");
  const { zsl, dict } = old.z;
  const { tree } = now.z;
  const nodes = zsl.toArray();
  for (let i = 0; dict.rehashing && i < 1e5; i++) dict.step();

  /** Bucket array, then for each entry walked: its chain link if it has one, and the node holding the name. */
  const byName = (ele: string) => {
    const b = dict.ht[0][dict.bucketOf(ele, 0)];
    const at = b.findIndex((e) => e.key === ele);
    return 1 + b.slice(0, at + 1).reduce((s, _, i) => s + 1 + (i < b.length - 1 ? 1 : 0), 0);
  };
  const sum = { name: [0, 0], rank: [0, 0], range: [0, 0], score: [0, 0] };
  for (let i = 0; i < SAMPLES; i++) {
    const at = Math.floor(rng() * Math.max(1, n - want));
    const node: SkipNode = nodes[at];
    const lookup = byName(node.ele);
    const climb: TraceHop[] = [];
    zsl.rankFromTail(node, climb);
    const seek: TraceHop[] = [];
    zsl.rank(node.score, node.ele, seek);
    const stepped = new Set(seek.filter((h) => h.moved).map((h) => h.to));
    const compared = new Set(seek.flatMap((h) => (h.to === null ? [] : [h.to])));
    // Everything returned is a node of its own. The header node is one more.
    const ids = nodes.slice(at, Math.min(n, at + want)).map((x) => x.id);
    sum.name[0] += lookup;
    sum.rank[0] += lookup + climb.length - 1;
    sum.range[0] += 1 + new Set([...stepped, ...ids]).size;
    sum.score[0] += 1 + new Set([...compared, ...ids]).size;

    const up: ZNode[] = [];
    tree.rank(node.ele, up);
    const down: ZNode[] = [];
    tree.walk(tree.atRank(at, down), want, down);
    const found: ZNode[] = [];
    tree.walk(tree.seekScore(node.score, false, found), ids.length, found);
    // The index, the table of leaf numbers, then pages.
    sum.name[1] += 3;
    sum.rank[1] += 2 + up.length;
    sum.range[1] += down.length;
    sum.score[1] += new Set(found).size;
  }
  const avg = (x: number) => Math.round((x / SAMPLES) * 10) / 10;
  const row = (op: string, [skip, t]: number[]) => ({ op, skip: avg(skip), tree: avg(t) });
  const parts = old.r.memoryParts(old.kv);
  return {
    reads: [
      row("Read the score of one member (ZSCORE)", sum.name),
      row("Find the position of one member (ZRANK)", sum.rank),
      row(`Read ${plural(want, "member")} by place (ZRANGE)`, sum.range),
      row(`Read ${plural(want, "member")} by score (ZRANGE BYSCORE)`, sum.score),
    ],
    skipBytes: Math.round(old.r.keyMemory(old.kv) / n),
    treeBytes: Math.round(now.r.keyMemory(now.kv) / n),
    skipBlocks: parts.length,
    treeBlocks: 1 + tree.memory().reduce((s, p) => s + p.n, 0),
    fill: Math.round((100 * n) / (tree.leaves().length * tree.leafMax)),
  };
}
