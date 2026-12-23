/**
 * The skip list from src/t_zset.c: p = 1/4, at most 32 levels, a span on every forward
 * pointer (so ranks are sums of spans) and a backward pointer on level 0.
 */
import { makeRng } from "./util";

export const MAX_LEVEL = 32;
export const P = 0.25;

export interface SkipNode {
  id: number;
  ele: string;
  score: number;
  backward: SkipNode | null;
  level: { forward: SkipNode | null; span: number }[];
}

export interface TraceHop {
  /** Node standing on (0 is the header). */
  from: number;
  level: number;
  /** Node compared against, or null for the end of the level. */
  to: number | null;
  moved: boolean;
}

export function compare(aScore: number, aEle: string, bScore: number, bEle: string): number {
  if (aScore !== bScore) return aScore < bScore ? -1 : 1;
  return aEle < bEle ? -1 : aEle > bEle ? 1 : 0;
}

export class SkipList {
  header: SkipNode;
  tail: SkipNode | null = null;
  length = 0;
  level = 1;
  private nextId = 1;
  private rng: () => number;

  constructor(seed = 7) {
    this.rng = makeRng(seed);
    this.header = {
      id: 0,
      ele: "",
      score: -Infinity,
      backward: null,
      level: Array.from({ length: MAX_LEVEL }, () => ({ forward: null, span: 0 })),
    };
  }

  /** zslRandomLevel: keep adding a level while a 1-in-4 coin comes up. */
  randomLevel(): number {
    let l = 1;
    while (this.rng() < P) l++;
    return Math.min(l, MAX_LEVEL);
  }

  insert(score: number, ele: string, forcedLevel?: number, trace?: TraceHop[]): SkipNode {
    const level = Math.min(MAX_LEVEL, Math.max(1, forcedLevel ?? this.randomLevel()));
    const node: SkipNode = {
      id: this.nextId++,
      ele,
      score,
      backward: null,
      level: Array.from({ length: level }, () => ({ forward: null, span: 0 })),
    };
    this.link(node, trace);
    return node;
  }

  private walk(score: number, ele: string, trace?: TraceHop[]): { update: SkipNode[]; rank: number[] } {
    const update: SkipNode[] = [];
    const rank: number[] = [];
    let x = this.header;
    for (let i = this.level - 1; i >= 0; i--) {
      rank[i] = i === this.level - 1 ? 0 : rank[i + 1];
      while (true) {
        const f = x.level[i].forward;
        const go = f !== null && compare(f.score, f.ele, score, ele) < 0;
        trace?.push({ from: x.id, level: i, to: f?.id ?? null, moved: go });
        if (!go || !f) break;
        rank[i] += x.level[i].span;
        x = f;
      }
      update[i] = x;
    }
    return { update, rank };
  }

  /** zslInsertNode */
  private link(node: SkipNode, trace?: TraceHop[]): void {
    const { update, rank } = this.walk(node.score, node.ele, trace);
    const level = node.level.length;
    if (level > this.level) {
      for (let i = this.level; i < level; i++) {
        rank[i] = 0;
        update[i] = this.header;
        update[i].level[i].span = this.length;
      }
      this.level = level;
    }
    for (let i = 0; i < level; i++) {
      node.level[i].forward = update[i].level[i].forward;
      update[i].level[i].forward = node;
      node.level[i].span = update[i].level[i].span - (rank[0] - rank[i]);
      update[i].level[i].span = rank[0] - rank[i] + 1;
    }
    for (let i = level; i < this.level; i++) update[i].level[i].span++;
    node.backward = update[0] === this.header ? null : update[0];
    const next = node.level[0].forward;
    if (next) next.backward = node;
    else this.tail = node;
    this.length++;
  }

  /** zslUnlinkNode */
  private unlink(node: SkipNode, update: SkipNode[]): void {
    for (let i = 0; i < this.level; i++) {
      const u = update[i].level[i];
      if (u.forward === node) {
        u.span += node.level[i].span - 1;
        u.forward = node.level[i].forward;
      } else u.span--;
    }
    const next = node.level[0].forward;
    if (next) next.backward = node.backward;
    else this.tail = node.backward;
    while (this.level > 1 && this.header.level[this.level - 1].forward === null) {
      this.header.level[this.level - 1].span = 0;
      this.level--;
    }
    this.length--;
  }

  delete(score: number, ele: string, trace?: TraceHop[]): boolean {
    const { update } = this.walk(score, ele, trace);
    const x = update[0].level[0].forward;
    if (!x || x.score !== score || x.ele !== ele) return false;
    this.unlink(x, update);
    return true;
  }

  /** zslUpdateScore. Returns "in-place" when the neighbours still bracket the new score. */
  updateScore(node: SkipNode, score: number): "in-place" | "relinked" {
    const next = node.level[0].forward;
    if ((node.backward === null || node.backward.score < score) && (next === null || next.score > score)) {
      node.score = score;
      return "in-place";
    }
    const { update } = this.walk(node.score, node.ele);
    this.unlink(node, update);
    node.score = score;
    this.link(node);
    return "relinked";
  }

  /** 1-based rank, or 0 when absent (zslGetRank). */
  rank(score: number, ele: string, trace?: TraceHop[]): number {
    let x = this.header;
    let rank = 0;
    for (let i = this.level - 1; i >= 0; i--) {
      while (true) {
        const f = x.level[i].forward;
        const go = f !== null && compare(f.score, f.ele, score, ele) <= 0;
        trace?.push({ from: x.id, level: i, to: f?.id ?? null, moved: go });
        if (!go || !f) break;
        rank += x.level[i].span;
        x = f;
      }
      if (x !== this.header && x.ele === ele && x.score === score) return rank;
    }
    return 0;
  }

  /** zslGetRankByNode, used by ZRANK since 8.6: follow each node's top lane to the tail. */
  rankFromTail(node: SkipNode, trace?: TraceHop[]): number {
    let left = 0;
    for (let x: SkipNode | null = node; x; ) {
      const level: number = x.level.length - 1;
      const next: SkipNode | null = x.level[level].forward;
      left += x.level[level].span;
      trace?.push({ from: x.id, level, to: next?.id ?? null, moved: next !== null });
      x = next;
    }
    return this.length - left;
  }

  /** Node at a 1-based rank, found by adding spans (zslGetElementByRank). */
  atRank(rank: number): SkipNode | null {
    let x = this.header;
    let seen = 0;
    for (let i = this.level - 1; i >= 0; i--) {
      let f = x.level[i].forward;
      while (f && seen + x.level[i].span <= rank) {
        seen += x.level[i].span;
        x = f;
        f = x.level[i].forward;
      }
      if (seen === rank && x !== this.header) return x;
    }
    return null;
  }

  toArray(): SkipNode[] {
    const out: SkipNode[] = [];
    for (let x = this.header.level[0].forward; x; x = x.level[0].forward) out.push(x);
    return out;
  }
}
