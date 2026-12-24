import type { Arrow, Box, Rect, View } from "../../data/architecture/types.ts";
export type Shape = "wide" | "tall";
type Point = [number, number];
type Side = "l" | "r" | "t" | "b";
const mid = (r: Rect): Point => [r[0] + r[2] / 2, r[1] + r[3] / 2];
/** The sides that an arrow leaves from and arrives at. Boxes beside each other are joined sideways, the others up and down. */
function sides(a: Rect, b: Rect): [Side, Side] {
  const gapX = Math.max(b[0] - (a[0] + a[2]), a[0] - (b[0] + b[2])),
    gapY = Math.max(b[1] - (a[1] + a[3]), a[1] - (b[1] + b[3]));
  const sideways = gapY < 0 || (gapX >= 12 && gapX > gapY);
  const [ax, ay] = mid(a),
    [bx, by] = mid(b);
  return sideways ? (bx > ax ? ["r", "l"] : ["l", "r"]) : by > ay ? ["b", "t"] : ["t", "b"];
}
const toward = (r: Rect, [x, y]: Point): Side => {
  const [cx, cy] = mid(r);
  if (x > r[0] + r[2]) return y < r[1] - 40 && Math.abs(x - cx) < r[2] ? "t" : "r";
  if (x < r[0]) return "l";
  return y > cy ? "b" : "t";
};
export interface Line {
  key: string;
  arrow: Arrow;
  d: string;
  /** The arrowhead. */ head: string;
  points: Point[];
}
const headOf = (side: Side, [x, y]: Point) => {
  const [a, b] = side === "l" ? [-1, 0] : side === "r" ? [1, 0] : side === "t" ? [0, -1] : [0, 1],
    n = (v: number) => Math.round(v * 10) / 10;
  return `M${n(x)} ${n(y)}L${n(x + a * 9 + b * 4.5)} ${n(y + b * 9 + a * 4.5)}L${n(x + a * 9 - b * 4.5)} ${n(y + b * 9 - a * 4.5)}z`;
};
/** Works out every arrow of a view. Arrows that share a side of a box get places of their own on it. */
export function route(view: View, shape: Shape): Line[] {
  const at = new Map(view.boxes.map((b: Box) => [b.key, b[shape]]));
  const plans = view.arrows
    .filter((x) => shape === "wide" || !x.wideOnly)
    .map((arrow) => {
      const a = at.get(arrow.from)!,
        b = at.get(arrow.to)!,
        via = arrow[shape] ?? [];
      const [s, e] = via.length ? [toward(a, via[0]!), toward(b, via.at(-1)!)] : sides(a, b);
      return { arrow, a, b, via, s, e };
    });
  const ports = new Map<string, { plan: (typeof plans)[number]; end: 0 | 1; aim: number }[]>();
  for (const p of plans)
    for (const end of [0, 1] as const) {
      const key = end ? p.arrow.to + p.e : p.arrow.from + p.s,
        side = end ? p.e : p.s,
        far = end ? (p.via.at(-1) ?? mid(p.a)) : (p.via[0] ?? mid(p.b));
      ports.set(key, [...(ports.get(key) ?? []), { plan: p, end, aim: side === "l" || side === "r" ? far[1] : far[0] }]);
    }
  const where = new Map<string, Point>();
  for (const [key, list] of ports) {
    const side = key.at(-1) as Side;
    list
      .sort((x, y) => x.aim - y.aim)
      .forEach(({ plan, end }, i) => {
        const r = end ? plan.b : plan.a,
          t = (i + 1) / (list.length + 1),
          along = list.length === 1 ? 0.5 : 0.5 + (t - 0.5) * 1.1;
        where.set(
          `${plan.arrow.from}>${plan.arrow.to}:${end}`,
          side === "l" ? [r[0], r[1] + r[3] * along] : side === "r" ? [r[0] + r[2], r[1] + r[3] * along] : side === "t" ? [r[0] + r[2] * along, r[1]] : [r[0] + r[2] * along, r[1] + r[3]],
        );
      });
  }
  return plans.map(({ arrow, via, s, e }) => {
    const key = `${arrow.from}>${arrow.to}`,
      p = where.get(`${key}:0`)!,
      q = where.get(`${key}:1`)!,
      n = (x: number) => Math.round(x * 10) / 10;
    const out = (side: Side, [x, y]: Point, by: number): Point => (side === "l" ? [x - by, y] : side === "r" ? [x + by, y] : side === "t" ? [x, y - by] : [x, y + by]);
    const tip = out(e, q, 7),
      head = headOf(e, q);
    if (!via.length) {
      const far = s === "l" || s === "r" ? Math.abs(tip[0] - p[0]) : Math.abs(tip[1] - p[1]),
        bend = Math.max(8, Math.min(60, far * 0.5)),
        c1 = out(s, p, bend),
        c2 = out(e, tip, bend);
      const points = Array.from({ length: 13 }, (_, i): Point => {
        const t = i / 12,
          u = 1 - t;
        return [0, 1].map((k) => u * u * u * p[k]! + 3 * u * u * t * c1[k]! + 3 * u * t * t * c2[k]! + t * t * t * tip[k]!) as Point;
      });
      return { key, arrow, head, points, d: `M${n(p[0])} ${n(p[1])}C${[c1, c2, tip].map((x) => `${n(x[0])} ${n(x[1])}`).join(" ")}` };
    }
    const points = [p, ...via, tip],
      corner = 10;
    let d = `M${n(p[0])} ${n(p[1])}`;
    for (let i = 1; i < points.length - 1; i++) {
      const [a, b, c] = [points[i - 1]!, points[i]!, points[i + 1]!],
        cut = (from: Point): Point => {
          const l = Math.hypot(from[0] - b[0], from[1] - b[1]) || 1,
            k = Math.min(corner, l / 2) / l;
          return [b[0] + (from[0] - b[0]) * k, b[1] + (from[1] - b[1]) * k];
        };
      const x = cut(a),
        y = cut(c);
      d += `L${n(x[0])} ${n(x[1])}Q${n(b[0])} ${n(b[1])} ${n(y[0])} ${n(y[1])}`;
    }
    return { key, arrow, head, points, d: `${d}L${n(tip[0])} ${n(tip[1])}` };
  });
}
/** The nearest box in the direction of an arrow key. */
export function neighbour(view: View, shape: Shape, key: string, dir: Side): string | undefined {
  const at = (b: Box) => mid(b[shape]),
    here = at(view.boxes.find((b) => b.key === key)!);
  let best: string | undefined,
    low = Infinity;
  for (const b of view.boxes) {
    if (b.key === key) continue;
    const [x, y] = at(b),
      dx = x - here[0],
      dy = y - here[1],
      ahead = dir === "l" ? -dx : dir === "r" ? dx : dir === "t" ? -dy : dy,
      aside = dir === "l" || dir === "r" ? Math.abs(dy) : Math.abs(dx);
    if (ahead < 8) continue;
    const cost = ahead + aside * 2.2;
    if (cost < low) {
      low = cost;
      best = b.key;
    }
  }
  return best;
}
/** Boxes that touch, and arrows that run over a box they don't belong to. Used by the tests. */
export function troubles(view: View, shape: Shape): string[] {
  const out: string[] = [],
    [w, h] = view.size[shape];
  view.boxes.forEach((a, i) => {
    const r = a[shape];
    if (r[0] < 0 || r[1] < 0 || r[0] + r[2] > w || r[1] + r[3] > h) out.push(`${a.key} leaves the picture`);
    for (const b of view.boxes.slice(i + 1)) {
      const q = b[shape];
      if (r[0] < q[0] + q[2] && q[0] < r[0] + r[2] && r[1] < q[1] + q[3] && q[1] < r[1] + r[3]) out.push(`${a.key} covers ${b.key}`);
    }
  });
  for (const l of route(view, shape))
    for (const b of view.boxes) {
      if (b.key === l.arrow.from || b.key === l.arrow.to) continue;
      const r = b[shape];
      const dense = l.points.flatMap((p, i) =>
        i
          ? Array.from({ length: 8 }, (_, k): Point => {
              const q = l.points[i - 1]!,
                t = (k + 1) / 8;
              return [q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t];
            })
          : [],
      );
      if (dense.some(([x, y]) => x > r[0] + 3 && x < r[0] + r[2] - 3 && y > r[1] + 3 && y < r[1] + r[3] - 3)) out.push(`${l.key} runs over ${b.key}`);
    }
  return out;
}
