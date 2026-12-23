/** Forty invented cafés around one town centre, in the same place every time. */
import { makeRng } from "@/engine/util";
import { search, type Hit } from "@/engine/ext/geo";
import { areas, boundsOf, boxOf, decode, interleave, scoreOf, scoresOf, type Area, type Box, type Cell, type Shape } from "@/engine/ext/geohash";

export const VIEW: Box = { lon: [2.24, 2.46], lat: [48.785, 48.925] };
export interface Place {
  ele: string;
  lon: number;
  lat: number;
  score: number;
}
export const PLACES: Place[] = (() => {
  const rng = makeRng(77);
  return Array.from({ length: 40 }, (_, i) => {
    // The average of two draws gathers them towards the middle.
    const at = ([a, b]: [number, number]) => Number((a + (b - a) * (0.06 + 0.88 * ((rng() + rng()) / 2))).toFixed(5));
    const [lon, lat] = [at(VIEW.lon), at(VIEW.lat)];
    return { ele: `cafe:${i + 1}`, lon, lat, score: scoreOf(lon, lat) };
  }).sort((a, b) => a.score - b.score);
})();
export const geoadd = () => `GEOADD cafes ${PLACES.map((p) => `${p.lon} ${p.lat} ${p.ele}`).join(" ")}`;

export interface GeoView {
  areas: (Area & { box: Box; range: [number, number] })[];
  bounds: Box;
  step: number;
  state: Map<string, "match" | "candidate" | "unread">;
  hits: Hit[];
  candidates: number;
  cells: number;
}
export function look(shape: Shape): GeoView {
  const list = areas(shape).map((a) => ({ ...a, box: boxOf(a.cell), range: scoresOf(a.cell) }));
  const res = search(PLACES, shape);
  const inCell = (p: Place) => list.some((a) => !a.skipped && p.score >= a.range[0] && p.score < a.range[1]);
  const matched = new Set(res.hits.map((h) => h.ele));
  return {
    areas: list, bounds: boundsOf(shape), step: list[0].cell.step, ...res,
    state: new Map(PLACES.map((p) => [p.ele, matched.has(p.ele) ? "match" : inCell(p) ? "candidate" : "unread"])),
  };
}
/** The 52 bits of a score, longitude first, then taking turns. */
export const scoreBits = (score: number) => Array.from({ length: 52 }, (_, i) => Number((BigInt(score) >> BigInt(51 - i)) & 1n));
export const cellBits = (c: Cell) => interleave(c).toString(2).padStart(2 * c.step, "0");
export { decode };
