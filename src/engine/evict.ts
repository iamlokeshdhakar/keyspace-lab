/**
 * Approximated LRU / LFU / LRM / TTL eviction, following src/evict.c in Redis 8.12.2:
 * a pool of 16 candidates that survives between evictions, refilled by sampling
 * maxmemory-samples keys at a time.
 */
export const EVPOOL_SIZE = 16;
export const LFU_INIT_VAL = 5;

export const POLICIES = [
  "noeviction",
  "allkeys-lru",
  "allkeys-lfu",
  "allkeys-lrm",
  "allkeys-random",
  "volatile-lru",
  "volatile-lfu",
  "volatile-lrm",
  "volatile-random",
  "volatile-ttl",
] as const;
export type Policy = (typeof POLICIES)[number];

export interface EvictMeta {
  key: string;
  /** Last access in ms (last write for LRM). Compared at one-second resolution, as in Redis. */
  lru: number;
  /** Logarithmic counter, 0 to 255. */
  freq: number;
  /** Minute of the last counter update. */
  ldt: number;
  expireAt: number | null;
}

export interface PoolEntry {
  key: string;
  idle: number;
}

export function lfuLogIncr(counter: number, factor: number, rnd: number): number {
  if (counter >= 255) return 255;
  const base = Math.max(0, counter - LFU_INIT_VAL);
  return rnd < 1 / (base * factor + 1) ? counter + 1 : counter;
}

export function lfuDecayed(freq: number, ldt: number, nowMs: number, decayMinutes: number): number {
  const elapsed = Math.max(0, Math.floor(nowMs / 60000) - ldt);
  const periods = decayMinutes ? Math.floor(elapsed / decayMinutes) : 0;
  return Math.max(0, freq - periods);
}

/** Higher means a better candidate. */
export function evictionScore(m: EvictMeta, policy: Policy, nowMs: number, decay = 1): number {
  if (policy.endsWith("lru") || policy.endsWith("lrm"))
    return (Math.floor(nowMs / 1000) - Math.floor(m.lru / 1000)) * 1000;
  if (policy.endsWith("lfu")) return 255 - lfuDecayed(m.freq, m.ldt, nowMs, decay);
  if (policy === "volatile-ttl") return Number.MAX_SAFE_INTEGER - (m.expireAt ?? 0);
  return 0;
}

function sample<T>(items: T[], n: number, rng: () => number): T[] {
  // dictGetSomeKeys returns neighbours from a random bucket; a contiguous run models that.
  if (items.length <= n) return items.slice();
  const start = Math.floor(rng() * items.length);
  return Array.from({ length: n }, (_, i) => items[(start + i) % items.length]);
}

export interface VictimResult {
  key: string | null;
  sampled: string[];
}

export class Evictor {
  pool: PoolEntry[] = [];

  /** evictionPoolPopulate: keep the pool sorted by score, best candidate last. */
  private populate(samples: EvictMeta[], policy: Policy, now: number, decay: number): void {
    for (const s of samples) {
      if (this.pool.some((p) => p.key === s.key)) continue;
      const idle = evictionScore(s, policy, now, decay);
      const k = this.pool.findIndex((p) => p.idle >= idle);
      const at = k === -1 ? this.pool.length : k;
      if (this.pool.length < EVPOOL_SIZE) this.pool.splice(at, 0, { key: s.key, idle });
      else if (at > 0) {
        this.pool.splice(at, 0, { key: s.key, idle });
        this.pool.shift();
      }
    }
  }

  pick(
    metas: Map<string, EvictMeta>,
    policy: Policy,
    opts: { now: number; samples: number; decay?: number; rng: () => number },
  ): VictimResult {
    if (policy === "noeviction") return { key: null, sampled: [] };
    const eligible = [...metas.values()].filter((m) => policy.startsWith("allkeys") || m.expireAt !== null);
    if (eligible.length === 0) return { key: null, sampled: [] };
    if (policy.endsWith("random")) {
      const v = eligible[Math.floor(opts.rng() * eligible.length)];
      return { key: v.key, sampled: [v.key] };
    }
    const sampled: string[] = [];
    for (let tries = 0; tries < 100; tries++) {
      const s = sample(eligible, opts.samples, opts.rng);
      sampled.push(...s.map((x) => x.key));
      this.populate(s, policy, opts.now, opts.decay ?? 1);
      while (this.pool.length) {
        const best = this.pool.pop() as PoolEntry;
        const m = metas.get(best.key);
        // Entries can be stale: the key may be gone, or no longer volatile.
        if (m && (policy.startsWith("allkeys") || m.expireAt !== null)) return { key: best.key, sampled };
      }
    }
    return { key: null, sampled };
  }
}
