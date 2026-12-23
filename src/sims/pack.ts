/**
 * Memory for many small counters: one key for each, or groups of them in hashes.
 * The sizes follow Redis 8.12: kvobjCreate, the listpack of t_hash.c, and the table without separate values of dict.c.
 */
import { DICT_ENTRY_NO_VALUE, DICT_STRUCT, kvobjBase, LP_EOF, LP_HDR, lpEntry, sizeClass } from "@/engine/sizes";

export const GROUPS = [1, 100, 500, 1000] as const;
export type Group = (typeof GROUPS)[number];
export interface Pack {
  keys: number;
  form: "string" | "listpack" | "hashtable";
  bytes: number;
  /** Field names that Redis compares to reach the last field. A table needs one or a few. */
  compared: number | null;
}

const power = (n: number) => Math.max(4, 2 ** Math.ceil(Math.log2(n)));
/** The table itself, and an entry for each item that is not the first in its bucket. The number of those is an average. */
export function table(n: number): number {
  const buckets = power(n);
  const first = buckets * (1 - Math.exp(-n / buckets));
  return sizeClass(buckets * 8) + Math.round(n - first) * DICT_ENTRY_NO_VALUE;
}
/** The sum of f over the lengths of the numbers 0 to n - 1 as text. */
function byDigits(n: number, f: (digits: number) => number): number {
  let sum = 0;
  for (let d = 1, from = 0; from < n; d++) {
    const to = Math.min(n, 10 ** d);
    sum += (to - from) * f(d);
    from = to;
  }
  return sum;
}
const NAME = "clicks:".length;

export function pack(total: number, per: Group, limit: number): Pack {
  const keys = Math.ceil(total / per);
  const heads = byDigits(keys, (d) => sizeClass(kvobjBase(NAME + d, false)));
  const main = table(keys);
  if (per === 1) return { keys, form: "string", bytes: heads + main, compared: null };
  if (per <= limit) {
    let block = LP_HDR + LP_EOF;
    for (let i = 0; i < per; i++) block += lpEntry(String(i)).total + lpEntry("1").total;
    return { keys, form: "listpack", bytes: heads + main + keys * sizeClass(block), compared: per };
  }
  // Field and value share one block: a header for each, the letters, and the zero bytes.
  const fields = byDigits(per, (d) => sizeClass(d + 2 + 1 + 4));
  return { keys, form: "hashtable", bytes: heads + main + keys * (DICT_STRUCT + table(per) + fields), compared: null };
}

/** Where a counter goes: the hash is the whole part of the division, and the field is the rest. */
export const place = (id: number, per: number) => ({ hash: Math.floor(id / per), field: id % per });
