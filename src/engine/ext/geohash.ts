/** Geohash arithmetic, after geohash.c and geohash_helper.c. Same constants, same order of operations. */
export const LON: [number, number] = [-180, 180];
export const LAT: [number, number] = [-85.05112878, 85.05112878];
export const STEP_MAX = 26;
export const EARTH_RADIUS = 6372797.560856;
const MERCATOR_MAX = 20037726.37;
const D_R = Math.PI / 180;

/** A square on the map: 2 × step bits, longitude and latitude taking turns. */
export interface Cell {
  lon: number;
  lat: number;
  step: number;
}
export interface Box {
  lon: [number, number];
  lat: [number, number];
}

/** interleave64: latitude in the even bits, longitude in the odd ones, so longitude comes first. */
export function interleave(c: Cell): bigint {
  let out = 0n;
  for (let i = 31n; i >= 0n; i--) out = (out << 2n) | (((BigInt(c.lon) >> i) & 1n) << 1n) | ((BigInt(c.lat) >> i) & 1n);
  return out;
}
export function deinterleave(bits: bigint, step: number): Cell {
  let lon = 0n;
  let lat = 0n;
  for (let i = 31n; i >= 0n; i--) {
    lon = (lon << 1n) | ((bits >> (2n * i + 1n)) & 1n);
    lat = (lat << 1n) | ((bits >> (2n * i)) & 1n);
  }
  return { lon: Number(lon), lat: Number(lat), step };
}
export function encode(lon: number, lat: number, step = STEP_MAX, latRange = LAT): Cell {
  const at = (v: number, [min, max]: [number, number]) => Math.floor(((v - min) / (max - min)) * 2 ** step);
  return { lon: at(lon, LON), lat: at(lat, latRange), step };
}
/** The sorted set score of a point: 52 bits, which a double holds exactly. */
export const scoreOf = (lon: number, lat: number) => Number(interleave(encode(lon, lat)));
export function boxOf(c: Cell): Box {
  const side = (i: number, [min, max]: [number, number]): [number, number] => [min + (i / 2 ** c.step) * (max - min), min + ((i + 1) / 2 ** c.step) * (max - min)];
  return { lon: side(c.lon, LON), lat: side(c.lat, LAT) };
}
/** decodeGeohash: the middle of the smallest cell, not the exact point that was stored. */
export function decode(score: number): [number, number] {
  const b = boxOf(deinterleave(BigInt(Math.trunc(score)), STEP_MAX));
  const mid = ([x, y]: [number, number], [min, max]: [number, number]) => Math.max(min, Math.min(max, (x + y) / 2));
  return [mid(b.lon, LON), mid(b.lat, LAT)];
}
/** The score range that a cell covers: from its bits padded with zeros up to the next cell, not included. */
export function scoresOf(c: Cell): [number, number] {
  const bits = interleave(c);
  const shift = BigInt(2 * (STEP_MAX - c.step));
  return [Number(bits << shift), Number((bits + 1n) << shift)];
}

export function distance(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const v = Math.sin((lon2 * D_R - lon1 * D_R) / 2);
  if (v === 0) return latDistance(lat1, lat2);
  const u = Math.sin((lat2 * D_R - lat1 * D_R) / 2);
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(u * u + Math.cos(lat1 * D_R) * Math.cos(lat2 * D_R) * v * v));
}
export const latDistance = (a: number, b: number) => EARTH_RADIUS * Math.abs(b * D_R - a * D_R);

/** Both sizes are in metres. */
export type Shape = { lon: number; lat: number } & ({ by: "radius"; radius: number } | { by: "box"; width: number; height: number });

/** Distance from the centre when the point is inside the shape, otherwise null. */
export function inside(s: Shape, lon: number, lat: number): number | null {
  if (s.by === "radius") {
    const d = distance(s.lon, s.lat, lon, lat);
    return d > s.radius ? null : d;
  }
  if (latDistance(lat, s.lat) > s.height / 2 || distance(lon, lat, s.lon, lat) > s.width / 2) return null;
  return distance(s.lon, s.lat, lon, lat);
}
/** geohashEstimateStepsByRadius: the finest cells of which nine still cover the search. */
export function stepsFor(radius: number, lat: number): number {
  if (radius === 0) return STEP_MAX;
  let step = 1;
  for (let m = radius; m < MERCATOR_MAX; m *= 2) step++;
  step -= 2;
  if (Math.abs(lat) > 66) step -= Math.abs(lat) > 80 ? 2 : 1;
  return Math.max(1, Math.min(STEP_MAX, step));
}
export function boundsOf(s: Shape): Box {
  const h = s.by === "radius" ? s.radius : s.height / 2;
  const w = s.by === "radius" ? s.radius : s.width / 2;
  const dLat = h / EARTH_RADIUS / D_R;
  const far = s.lat < 0 ? s.lat - dLat : s.lat + dLat;
  const dLon = w / EARTH_RADIUS / Math.cos(far * D_R) / D_R;
  return { lon: [s.lon - dLon, s.lon + dLon], lat: [s.lat - dLat, s.lat + dLat] };
}
export interface Area {
  name: string;
  cell: Cell;
  /** Left out because the search doesn't reach it. */
  skipped: boolean;
}
/** geohashCalculateAreasByShapeWGS84: the cell of the centre and its eight neighbours, in the order Redis visits them. */
export function areas(s: Shape): Area[] {
  const reach = s.by === "radius" ? s.radius : Math.sqrt((s.width / 2) ** 2 + (s.height / 2) ** 2);
  const b = boundsOf(s);
  let step = stepsFor(reach, s.lat);
  const wrap = (v: number) => ((v % 2 ** step) + 2 ** step) % 2 ** step;
  const near = (dx: number, dy: number): Cell => {
    const c = encode(s.lon, s.lat, step);
    return { lon: dx ? wrap(c.lon + dx) : c.lon, lat: dy ? wrap(c.lat + dy) : c.lat, step };
  };
  const short = boxOf(near(0, 1)).lat[1] < b.lat[1] || boxOf(near(0, -1)).lat[0] > b.lat[0] || boxOf(near(1, 0)).lon[1] < b.lon[1] || boxOf(near(-1, 0)).lon[0] > b.lon[0];
  if (step > 1 && short) step--;
  const c = boxOf(near(0, 0));
  const no = { south: false, north: false, west: false, east: false };
  if (step >= 2) {
    no.south = c.lat[0] < b.lat[0];
    no.north = c.lat[1] > b.lat[1];
    no.west = c.lon[0] < b.lon[0];
    no.east = c.lon[1] > b.lon[1];
  }
  const list: [string, number, number][] = [["centre", 0, 0], ["north", 0, 1], ["south", 0, -1], ["east", 1, 0], ["west", -1, 0], ["north east", 1, 1], ["north west", -1, 1], ["south east", 1, -1], ["south west", -1, -1]];
  return list.map(([name, dx, dy]) => ({ name, cell: near(dx, dy), skipped: name.split(" ").some((w) => no[w as keyof typeof no]) }));
}
