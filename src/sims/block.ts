/** From the length of a text to the block of memory that holds it. The rules are in src/engine/sizes.ts. */
import { SDS_MAX_PREALLOC, sdsAppend, sdsHdrSize, sdsNew, sdsReqType, sizeClass } from "@/engine/sizes";

/** Up to 41 bytes, a text can share a block with its key. This lab is about texts with a block of their own. */
export const MIN = 42;
export const MAX = 5_000_000;
export type How = "set" | "append";
export interface Plan {
  /** Bytes of text that Redis wants room for. */
  want: number;
  header: number;
  asked: number;
  block: number;
  room: number;
  /** Block sizes around this one. */
  near: number[];
}
export function plan(len: number, how: How): Plan {
  const full = { ...sdsNew(len - 1), alloc: len - 1 };
  const s = how === "set" ? sdsNew(len) : sdsAppend(full, 1).sds;
  const want = how === "set" ? len : len < SDS_MAX_PREALLOC ? len * 2 : len + SDS_MAX_PREALLOC;
  const header = sdsHdrSize(sdsReqType(want));
  const near = [s.bytes];
  while (near.length < 3) near.unshift(below(near[0]!));
  while (near.length < 5) near.push(sizeClass(near.at(-1)! + 1));
  return { want, header, asked: header + want + 1, block: s.bytes, room: s.alloc, near };
}
/** The next smaller block size. */
function below(n: number): number {
  let lo = 1;
  let hi = n - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (sizeClass(mid) < n) lo = mid;
    else hi = mid - 1;
  }
  return sizeClass(lo);
}
