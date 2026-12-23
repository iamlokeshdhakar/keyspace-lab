/** A list of accesses replayed against a small cache, so policies can be compared fairly. */
import { Evictor, evictionScore, LFU_INIT_VAL, lfuDecayed, lfuLogIncr, type EvictMeta, type Policy } from "@/engine/evict";
import { makeRng } from "@/engine/util";

export type Access = { t: "set" | "get"; key: string; ttl?: number } | { t: "wait"; s: number } | { t: "bless"; key: string };
export interface Eviction {
  step: number;
  key: string;
  sampled: string[];
  /** 1 is the key an exact policy would have picked. */
  trueRank: number;
  eligible: number;
}
export interface Replay {
  metas: Map<string, EvictMeta>;
  now: number;
  evictions: Eviction[];
  hits: number;
  misses: number;
  refused: number;
  last: string;
  /** Keys protected with BLESS SET key NO-EVICT (Redis 8.12). */
  blessed: Set<string>;
  /** Inserts allowed past the limit because only blessed keys were left to evict. */
  overshoot: number;
}

export function replay(accesses: Access[], o: { policy: Policy; samples: number; capacity: number; seed?: number; fillOnMiss?: boolean; stepMs?: number }): Replay {
  const rng = makeRng(o.seed ?? 3);
  const ev = new Evictor();
  const metas = new Map<string, EvictMeta>();
  const out: Replay = { metas, now: 0, evictions: [], hits: 0, misses: 0, refused: 0, last: "", blessed: new Set(), overshoot: 0 };
  const lfu = o.policy.endsWith("lfu");
  const lrm = o.policy.endsWith("lrm");
  const touch = (m: EvictMeta, write: boolean) => {
    if (lfu) {
      m.freq = lfuLogIncr(lfuDecayed(m.freq, m.ldt, out.now, 1), 10, rng());
      m.ldt = Math.floor(out.now / 60000);
    } else if (!lrm || write) m.lru = out.now;
  };
  /** Keys whose TTL is over leave without an eviction. Redis finds them on a read or in the background. */
  const expire = () => {
    const over = [...metas.values()].filter((m) => m.expireAt !== null && m.expireAt <= out.now).map((m) => m.key);
    for (const k of over) {
      metas.delete(k);
      out.blessed.delete(k);
    }
    return over;
  };
  const insert = (key: string, ttl: number | undefined, step: number) => {
    while (metas.size >= o.capacity) {
      const inScope = [...metas.values()].filter((m) => o.policy.startsWith("allkeys") || m.expireAt !== null);
      const eligible = inScope.filter((m) => !out.blessed.has(m.key));
      // evictionPoolPopulate skips blessed keys, so they are never sampled as victims.
      const open = new Map([...metas].filter(([k]) => !out.blessed.has(k)));
      const v = ev.pick(open, o.policy, { now: out.now, samples: o.samples, rng });
      if (v.key === null && o.policy !== "noeviction" && inScope.length > 0 && !eligible.length && metas.size < o.capacity + Math.floor(o.capacity / 4)) {
        // performEvictions tolerates up to 1.25 × maxmemory when only blessed keys are left.
        out.overshoot++;
        out.last = `Added ${key}. Every key that could go is protected, so nothing was deleted. Redis lets the memory grow over the limit, but only up to 1.25 times maxmemory.`;
        break;
      }
      if (v.key === null) {
        out.refused++;
        out.last = `${key} was refused. Redis answered: (error) OOM command not allowed when used memory > 'maxmemory'.`;
        return;
      }
      const victim = metas.get(v.key) as EvictMeta;
      const score = evictionScore(victim, o.policy, out.now);
      const better = eligible.filter((m) => evictionScore(m, o.policy, out.now) > score).length;
      out.evictions.push({ step, key: v.key, sampled: [...new Set(v.sampled)], trueRank: better + 1, eligible: eligible.length });
      metas.delete(v.key);
      out.blessed.delete(v.key);
      out.last = `Added ${key}. There was no room, so Redis deleted ${v.key}.`;
    }
    metas.set(key, { key, lru: out.now, freq: LFU_INIT_VAL, ldt: Math.floor(out.now / 60000), expireAt: ttl ? out.now + ttl * 1000 : null });
  };
  accesses.forEach((a, step) => {
    out.now += a.t === "wait" ? a.s * 1000 : (o.stepMs ?? 1000);
    const over = expire();
    if (a.t === "wait") {
      out.last = `${a.s} seconds later.${over.length ? ` The TTL of ${over.join(", ")} is over, so ${over.length === 1 ? "this key is" : "these keys are"} gone.` : ""}`;
      return;
    }
    if (a.t === "bless") {
      if (!metas.has(a.key)) out.last = `BLESS SET ${a.key} NO-EVICT failed: (error) ERR no such key.`;
      else if (out.blessed.delete(a.key)) out.last = `BLESS CLEAR ${a.key} NO-EVICT: ${a.key} is not protected any more.`;
      else {
        out.blessed.add(a.key);
        out.last = `BLESS SET ${a.key} NO-EVICT: ${a.key} is protected. Redis will not delete it to make room.`;
      }
      return;
    }
    const m = metas.get(a.key);
    out.last = m ? `${a.t === "get" ? "Read" : "Wrote"} ${a.key}.` : `Added ${a.key}.`;
    if (a.t === "get") {
      if (m) {
        out.hits++;
        touch(m, false);
      } else {
        out.misses++;
        out.last = `${a.key} is not there.`;
        if (o.fillOnMiss) insert(a.key, a.ttl, step);
      }
    } else if (m) {
      touch(m, true);
      m.expireAt = a.ttl ? out.now + a.ttl * 1000 : null;
    } else insert(a.key, a.ttl, step);
  });
  return out;
}

/** Reads with a popular head: item i is chosen with weight 1 / (i + 1). */
export function skewedReads(n: number, keys: number, seed = 21): Access[] {
  const rng = makeRng(seed);
  const cdf: number[] = [];
  let sum = 0;
  for (let i = 0; i < keys; i++) cdf.push((sum += 1 / (i + 1)));
  return Array.from({ length: n }, () => {
    const x = rng() * sum;
    return { t: "get" as const, key: `p${cdf.findIndex((c) => c >= x) + 1}` };
  });
}

/** The hit rate of a cache that always removes the item nobody has used for the longest time. */
export function perfectLru(accesses: Access[], capacity: number): number {
  const order = new Set<string>();
  let hits = 0;
  let reads = 0;
  for (const a of accesses) {
    if (a.t === "wait") continue;
    if (a.t === "get") reads++;
    if (order.delete(a.key)) hits += a.t === "get" ? 1 : 0;
    else if (order.size >= capacity) order.delete(order.values().next().value as string);
    order.add(a.key);
  }
  return reads ? hits / reads : 0;
}

export type Workload = "steady" | "scan" | "trend";
export const SHOP = { items: 1000, popular: 80, room: 100 };
/**
 * Three parts of reads: before, a part in which something may change, and after.
 * 9 of 10 reads go to one of 80 popular items, the others to any item.
 */
export function workload(kind: Workload, seed = 21): { reads: Access[]; marks: [number, number, number] } {
  const rng = makeRng(seed);
  const one = (from: number): Access => ({ t: "get", key: `p${rng() < 0.9 ? from + Math.floor(rng() * SHOP.popular) : 1 + Math.floor(rng() * SHOP.items)}` });
  const many = (n: number, from: number) => Array.from({ length: n }, () => one(from));
  const a = many(3000, 1);
  // At night a program reads every item once, in a row. With a trend, 80 other items are popular from now on.
  const b = kind === "scan" ? Array.from({ length: SHOP.items }, (_, i): Access => ({ t: "get", key: `p${i + 1}` })) : many(500, kind === "trend" ? 501 : 1);
  const c = many(500, kind === "trend" ? 501 : 1);
  return { reads: [...a, ...b, ...c], marks: [a.length, a.length + b.length, a.length + b.length + c.length] };
}

/** The hit rate in each of the three parts, in percent. 100 reads take one second. */
export function hitRates(kind: Workload, policy: Policy, seed = 21): [number, number, number] {
  const { reads, marks } = workload(kind, seed);
  const hits = marks.map((m) => replay(reads.slice(0, m), { policy, samples: 5, capacity: SHOP.room, fillOnMiss: true, seed, stepMs: 10 }).hits);
  const rate = (i: number) => ((hits[i] - (i ? hits[i - 1] : 0)) / (marks[i] - (i ? marks[i - 1] : 0))) * 100;
  return [rate(0), rate(1), rate(2)];
}
