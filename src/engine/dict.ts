/**
 * The hash table from src/dict.c: two tables, chained buckets, incremental rehash.
 *
 * Simplifications: the hash function is FNV-1a with a fixed seed (Redis uses SipHash with a
 * random seed), and a rehash step always moves the bucket at rehashidx (since 8.x Redis may
 * instead move the bucket it is already touching, to be kinder to the CPU cache).
 */
import { hash32 } from "./util";

export interface DictEntry<V> {
  key: string;
  val: V;
}

const INITIAL = 4;
const MIN_FILL = 8;

function nextPower(n: number): number {
  let s = INITIAL;
  while (s < n) s *= 2;
  return s;
}

export class Dict<V> {
  ht: [DictEntry<V>[][], DictEntry<V>[][]] = [[], []];
  used: [number, number] = [0, 0];
  rehashidx = -1;
  onEvent: ((text: string) => void) | null = null;

  constructor(sizeHint = 0) {
    if (sizeHint > 0) this.ht[0] = this.alloc(nextPower(sizeHint));
  }

  private alloc(n: number): DictEntry<V>[][] {
    return Array.from({ length: n }, () => []);
  }

  get size(): number {
    return this.used[0] + this.used[1];
  }

  get buckets(): number {
    return this.ht[0].length + this.ht[1].length;
  }

  get rehashing(): boolean {
    return this.rehashidx !== -1;
  }

  /** dictRehash(d, 1): move one non-empty bucket, visiting at most 10 empty ones. */
  step(): void {
    if (!this.rehashing) return;
    let empty = 10;
    if (this.used[0] > 0) {
      while (this.ht[0][this.rehashidx].length === 0) {
        this.rehashidx++;
        if (--empty === 0) return;
      }
      for (const e of this.ht[0][this.rehashidx]) {
        this.ht[1][hash32(e.key) & (this.ht[1].length - 1)].unshift(e);
        this.used[0]--;
        this.used[1]++;
      }
      this.ht[0][this.rehashidx] = [];
      this.rehashidx++;
    }
    if (this.used[0] === 0) {
      this.ht = [this.ht[1], []];
      this.used = [this.used[1], 0];
      this.rehashidx = -1;
      this.onEvent?.(`Redis has now moved all entries to the new table with ${this.ht[0].length} places (buckets) and removed the old one. The rehash is finished.`);
    }
  }

  private resizeTo(n: number, why: string): void {
    const size = nextPower(n);
    if (size === this.ht[0].length) return;
    if (this.ht[0].length === 0) {
      this.ht[0] = this.alloc(size);
      return;
    }
    this.ht[1] = this.alloc(size);
    this.rehashidx = 0;
    this.onEvent?.(`${why}. So Redis created a second table with ${size} places (buckets). It moves the entries there a few at a time, which is called an incremental rehash.`);
    if (this.used[0] === 0) this.step();
  }

  find(key: string, step = true): DictEntry<V> | undefined {
    if (this.size === 0) return undefined;
    if (step) this.step();
    const h = hash32(key);
    for (const t of [0, 1] as const) {
      if (this.ht[t].length === 0) continue;
      const e = this.ht[t][h & (this.ht[t].length - 1)].find((x) => x.key === key);
      if (e) return e;
      if (!this.rehashing) break;
    }
    return undefined;
  }

  /** Adds or replaces. Returns true when the key is new. */
  set(key: string, val: V): boolean {
    this.step();
    const e = this.find(key, false);
    if (e) {
      e.val = val;
      return false;
    }
    // dictExpandIfNeeded
    if (!this.rehashing) {
      if (this.ht[0].length === 0) this.ht[0] = this.alloc(INITIAL);
      else if (this.used[0] >= this.ht[0].length) this.resizeTo(this.used[0] + 1, "The table has as many entries as places");
    }
    const t = this.rehashing ? 1 : 0;
    this.ht[t][hash32(key) & (this.ht[t].length - 1)].unshift({ key, val });
    this.used[t]++;
    return true;
  }

  delete(key: string): boolean {
    this.step();
    const h = hash32(key);
    for (const t of [0, 1] as const) {
      if (this.ht[t].length === 0) continue;
      const b = this.ht[t][h & (this.ht[t].length - 1)];
      const i = b.findIndex((x) => x.key === key);
      if (i >= 0) {
        b.splice(i, 1);
        this.used[t]--;
        // dictShrinkIfNeeded: at most one element per eight buckets.
        if (!this.rehashing && this.ht[0].length > INITIAL && this.used[0] * MIN_FILL <= this.ht[0].length)
          this.resizeTo(this.used[0], "The table is at most 1/8 full");
        return true;
      }
      if (!this.rehashing) break;
    }
    return false;
  }

  entries(): DictEntry<V>[] {
    return [...this.ht[0].flat(), ...this.ht[1].flat()];
  }

  bucketOf(key: string, table: 0 | 1): number {
    return this.ht[table].length ? hash32(key) & (this.ht[table].length - 1) : -1;
  }
}
