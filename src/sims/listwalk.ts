/**
 * How Redis finds a position in a long list, after quicklistInitIteratorAtIdx() in quicklist.c and lpSeek() in listpack.c.
 * It starts at the nearer end, goes past whole nodes and then steps through the entries of one node.
 */
import { QUICKLIST_NODE, QUICKLIST_STRUCT, sdsHdrSize, sdsReqType, sizeClass } from "@/engine/sizes";

/** Every value looks like name:0000001. It has 12 letters, and its entry in a listpack has 14 bytes. */
export const VALUE = 12;
export const ENTRY = VALUE + 2;
const OVERHEAD = 7;
export const LIMITS = { "-1": 4096, "-2": 8192, "-5": 65536 } as const;
export type Limit = keyof typeof LIMITS;

export interface Walk {
  nodes: number;
  perNode: number;
  /** The node with the value, counted from 0. */
  node: number;
  from: "front" | "back";
  /** Whole nodes that Redis goes past, and entries that it steps over inside the last one. */
  passed: number;
  steps: number;
  /** Values that a linked list with one value in each node would have to go past, from the nearer end. */
  linked: number;
}
export function walk(length: number, index: number, limit: Limit): Walk {
  // Before it adds a value, Redis allows for its letters and 8 more bytes (_quicklistNodeAllowInsert).
  const perNode = Math.min(length, Math.floor((LIMITS[limit] - OVERHEAD - VALUE - 8) / ENTRY) + 1);
  const nodes = Math.ceil(length / perNode);
  const node = Math.floor(index / perNode);
  const back = index > (length - 1) / 2;
  const here = node === nodes - 1 ? length - node * perNode : perNode;
  const offset = index - node * perNode;
  return { nodes, perNode, node, from: back ? "back" : "front", passed: back ? nodes - 1 - node : node, steps: offset > here / 2 ? here - offset - 1 : offset, linked: Math.min(index, length - 1 - index) };
}

/** Memory of a list where every value has a node of its own: two neighbours, one address, and the value. */
export const linkedMemory = (lengths: number[]) => lengths.reduce((n, l) => n + 24 + sizeClass(sdsHdrSize(sdsReqType(l)) + l + 1), 0);
export function memory(length: number, limit: Limit): { quick: number; linked: number } {
  const { nodes, perNode } = walk(length, 0, limit);
  const last = length - (nodes - 1) * perNode;
  const block = (n: number) => sizeClass(OVERHEAD + n * ENTRY);
  return { quick: QUICKLIST_STRUCT + nodes * QUICKLIST_NODE + (nodes - 1) * block(perNode) + block(last), linked: length * (24 + sizeClass(1 + VALUE + 1)) };
}
