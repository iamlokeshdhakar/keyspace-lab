/** Binary search in a sorted row of numbers, after intsetSearch() in intset.c. Positions start at 0. */
import { intsetWidth } from "@/engine/sizes";

export interface Look {
  /** What is left of the row before this look. */
  from: number;
  to: number;
  at: number;
  value: number;
  result: "same" | "bigger" | "smaller";
}
export interface Search {
  looks: Look[];
  /** Redis compares with the two ends first. It stops there if the number can't be between them. */
  outside: "before" | "after" | null;
  found: boolean;
}
export function search(row: number[], wanted: number): Search {
  if (!row.length) return { looks: [], outside: null, found: false };
  if (wanted > row[row.length - 1]) return { looks: [], outside: "after", found: false };
  if (wanted < row[0]) return { looks: [], outside: "before", found: false };
  const looks: Look[] = [];
  let min = 0;
  let max = row.length - 1;
  while (max >= min) {
    const at = (min + max) >> 1;
    const value = row[at];
    const result = wanted === value ? "same" : wanted > value ? "bigger" : "smaller";
    looks.push({ from: min, to: max, at, value, result });
    if (result === "same") return { looks, outside: null, found: true };
    if (result === "bigger") min = at + 1;
    else max = at - 1;
  }
  return { looks, outside: null, found: false };
}

export const BIGGEST = { small: 0, medium: 70_000, large: 5_000_000_000 } as const;
export type Biggest = keyof typeof BIGGEST;
/** The numbers 10, 20, 30 and so on. If one big number is wanted, it takes the last place. */
export function row(n: number, biggest: Biggest): number[] {
  const out = Array.from({ length: n }, (_, i) => (i + 1) * 10);
  if (BIGGEST[biggest]) out[n - 1] = BIGGEST[biggest];
  return out;
}
export const width = (r: number[]) => r.reduce((m, v) => Math.max(m, intsetWidth(BigInt(v))), 2);
export const HEADER = 8;
export const bytes = (r: number[]) => HEADER + r.length * width(r);
