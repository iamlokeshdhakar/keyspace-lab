/** Geo commands, after geo.c. There is no geo type: every one of them reads or writes a sorted set. */
import { COMMANDS } from "../commands";
import { arr, bulk, bulks, err, int, NIL, type Reply } from "../reply";
import type { MiniRedis } from "../redis";
import { fmtDouble } from "../util";
import { dbl, fail, num, SYNTAX, up, type Def } from "./kit";
import { areas, decode, distance, encode, inside, interleave, LAT, LON, scoreOf, scoresOf, type Shape } from "./geohash";

const ALPHABET = "0123456789bcdefghjkmnpqrstuvwxyz";
const zset = (r: MiniRedis, k: string) => r.typed(k, "zset");
const UNITS: Record<string, number> = { M: 1, KM: 1000, FT: 0.3048, MI: 1609.34 };
const unit = (s: string) => UNITS[up(s)] ?? fail("ERR unsupported unit provided. please use M, KM, FT, MI");

function lonLat(a: string, b: string): [number, number] {
  const [lon, lat] = [dbl(a), dbl(b)];
  const f = (v: number) => (Number.isFinite(v) ? v.toFixed(6) : fmtDouble(v));
  if (lon < LON[0] || lon > LON[1] || lat < LAT[0] || lat > LAT[1]) fail(`ERR invalid longitude,latitude pair ${f(lon)},${f(lat)}`);
  return [lon, lat];
}
/** Four decimals, rounded half to even like llrint. */
function meters(d: number): Reply {
  const x = d * 10000;
  let n = Math.round(x);
  if (Math.abs(x - Math.trunc(x)) === 0.5 && n % 2) n--;
  const s = String(n).padStart(5, "0");
  return bulk(`${s.slice(0, -4)}.${s.slice(-4)}`);
}
/** Redis 7.0 printed coordinates with 17 decimals. Newer servers print the shortest number that reads back the same. */
const coord = (r: MiniRedis, v: number) => bulk(r.profile === "7.0" ? v.toFixed(17).replace(/\.?0+$/, "").replace(/^-0$/, "0") : fmtDouble(v));

export interface Hit {
  ele: string;
  score: number;
  dist: number;
  lon: number;
  lat: number;
}
/** membersOfAllNeighbors. `limit` stops early, as COUNT n ANY does. */
export function search(items: { ele: string; score: number }[], shape: Shape, limit = 0): { hits: Hit[]; candidates: number; cells: number } {
  const hits: Hit[] = [];
  let candidates = 0;
  let cells = 0;
  let before = "";
  for (const { cell, skipped } of areas(shape)) {
    const id = `${cell.lon}/${cell.lat}`;
    // Around the whole earth a neighbour can be the same cell again.
    if (skipped || id === before) continue;
    if (limit && hits.length >= limit) break;
    before = id;
    cells++;
    const [min, max] = scoresOf(cell);
    for (const it of items) {
      if (it.score < min || it.score >= max) continue;
      candidates++;
      const [lon, lat] = decode(it.score);
      const dist = inside(shape, lon, lat);
      if (dist !== null) hits.push({ ...it, dist, lon, lat });
      if (limit && hits.length >= limit) break;
    }
  }
  return { hits, candidates, cells };
}

function geosearch(r: MiniRedis, a: string[], store: boolean): Reply {
  const at = store ? 3 : 2;
  const z = zset(r, a[store ? 2 : 1]);
  const withs = { dist: false, hash: false, coord: false };
  let from: [number, number] | null = null;
  let member = false;
  let by: { shape: { by: "radius"; radius: number } | { by: "box"; width: number; height: number }; unit: number } | null = null;
  let sort: "" | "ASC" | "DESC" = "";
  let any = false;
  let count = 0;
  let storedist = false;
  for (let i = at; i < a.length; i++) {
    const o = up(a[i]);
    const more = a.length - 1 - i;
    if (o === "WITHDIST") withs.dist = true;
    else if (o === "WITHHASH") withs.hash = true;
    else if (o === "WITHCOORD") withs.coord = true;
    else if (o === "ANY") any = true;
    else if (o === "ASC" || o === "DESC") sort = o;
    else if (o === "COUNT" && more) {
      count = num(a[++i]);
      if (count <= 0) return err("ERR COUNT must be > 0");
    } else if (o === "STOREDIST" && store) storedist = true;
    else if (o === "FROMMEMBER" && more && (member || !from)) {
      i++;
      member = true;
      if (!z) continue;
      const s = r.zsetScore(z, a[i]);
      if (s === undefined) return err("ERR could not decode requested zset member");
      from = decode(s);
    } else if (o === "FROMLONLAT" && more >= 2 && !member) {
      from = lonLat(a[i + 1], a[i + 2]);
      i += 2;
    } else if (o === "BYRADIUS" && more >= 2 && by?.shape.by !== "box") {
      const radius = dbl(a[i + 1], "ERR need numeric radius");
      if (radius < 0) return err("ERR radius cannot be negative");
      const u = unit(a[i + 2]);
      by = { shape: { by: "radius", radius: radius * u }, unit: u };
      i += 2;
    } else if (o === "BYBOX" && more >= 3 && by?.shape.by !== "radius") {
      const width = dbl(a[i + 1], "ERR need numeric width");
      const height = dbl(a[i + 2], "ERR need numeric height");
      if (width < 0 || height < 0) return err("ERR height or width cannot be negative");
      const u = unit(a[i + 3]);
      by = { shape: { by: "box", width: width * u, height: height * u }, unit: u };
      i += 3;
    } else return err(SYNTAX);
  }
  if (store && (withs.dist || withs.hash || withs.coord)) return err("ERR GEOSEARCHSTORE is not compatible with WITHDIST, WITHHASH and WITHCOORD options");
  const name = a[0];
  if (!member && !from) return err(`ERR exactly one of FROMMEMBER or FROMLONLAT can be specified for ${name}`);
  if (!by) return err(`ERR exactly one of BYRADIUS and BYBOX can be specified for ${name}`);
  if (any && !count) return err("ERR the ANY argument requires COUNT argument");
  if (!z || !from) {
    if (!store) return arr([]);
    r.remove(a[1]);
    return int(0);
  }
  const res = search(r.zsetItems(z), { lon: from[0], lat: from[1], ...by.shape }, any ? count : 0);
  let hits = res.hits;
  if (sort || (count && !any)) hits = hits.slice().sort((x, y) => (sort === "DESC" ? y.dist - x.dist : x.dist - y.dist));
  if (count) hits = hits.slice(0, count);
  const u = by.unit;
  r.note(`Redis divides the map into boxes (cells). It read the members in ${res.cells} ${res.cells === 1 ? "box" : "boxes"} near your point and measured the distance to ${res.candidates} of them. ${res.hits.length} ${res.hits.length === 1 ? "is" : "are"} inside the area you asked for.`);
  if (store) {
    if (!hits.length) {
      r.remove(a[1]);
      return int(0);
    }
    const kv = r.put(a[1], r.zsetCreate(hits.length, Math.max(...hits.map((h) => h.ele.length))));
    for (const h of hits) r.zsetAdd(kv, h.ele, storedist ? h.dist / u : h.score);
    return int(hits.length);
  }
  if (!withs.dist && !withs.hash && !withs.coord) return bulks(hits.map((h) => h.ele));
  return arr(
    hits.map((h) => arr([bulk(h.ele), ...(withs.dist ? [meters(h.dist / u)] : []), ...(withs.hash ? [int(Math.trunc(h.score))] : []), ...(withs.coord ? [arr([coord(r, h.lon), coord(r, h.lat)])] : [])])),
  );
}

export function registerGeo(def: Def): void {
  def("GEOADD key [NX|XX] [CH] longitude latitude member [longitude latitude member ...]", -5, "geo", "O(log N) per member", "Store positions as scores of a sorted set", "wm", (r, a) => {
    let i = 2;
    while (i < a.length && ["NX", "XX", "CH"].includes(up(a[i]))) i++;
    const flags = a.slice(2, i);
    if ((a.length - i) % 3 || (flags.some((f) => up(f) === "NX") && flags.some((f) => up(f) === "XX"))) return err(SYNTAX);
    const argv = ["ZADD", a[1], ...flags];
    for (; i < a.length; i += 3) argv.push(String(scoreOf(...lonLat(a[i], a[i + 1]))), a[i + 2]);
    const reply = COMMANDS.zadd.run(r, argv);
    r.note("A place has two numbers, its longitude and its latitude. Redis combined them into one number of 52 bits and stored it as the member's score.");
    return reply;
  });
  def("GEOPOS key [member ...]", -2, "geo", "O(1) per member", "Read positions back", "", (r, a) => {
    const z = zset(r, a[1]);
    return arr(
      a.slice(2).map((m): Reply => {
        const s = z ? r.zsetScore(z, m) : undefined;
        return s === undefined ? { t: "nilarray" } : arr(decode(s).map((v) => coord(r, v)));
      }),
    );
  });
  def("GEODIST key member1 member2 [M|KM|FT|MI]", -4, "geo", "O(1)", "Distance between two members", "", (r, a) => {
    const u = a.length === 5 ? unit(a[4]) : 1;
    if (a.length > 5) return err(SYNTAX);
    const z = zset(r, a[1]);
    const [s, t] = [z && r.zsetScore(z, a[2]), z && r.zsetScore(z, a[3])];
    if (s === undefined || t === undefined || s === null || t === null) return NIL;
    return meters(distance(...decode(s), ...decode(t)) / u);
  });
  def("GEOHASH key [member ...]", -2, "geo", "O(1) per member", "Positions as standard geohash strings", "", (r, a) => {
    const z = zset(r, a[1]);
    return arr(
      a.slice(2).map((m) => {
        const s = z ? r.zsetScore(z, m) : undefined;
        if (s === undefined) return NIL;
        // The standard uses latitudes from -90 to 90, so the point is encoded again.
        const bits = interleave(encode(...decode(s), 26, [-90, 90]));
        let out = "";
        for (let i = 0; i < 10; i++) out += ALPHABET[Number((bits >> BigInt(52 - (i + 1) * 5)) & 31n)];
        return bulk(`${out}0`);
      }),
    );
  });
  def("GEOSEARCH key FROMMEMBER member|FROMLONLAT lon lat BYRADIUS r unit|BYBOX w h unit [ASC|DESC] [COUNT n [ANY]] [WITHCOORD] [WITHDIST] [WITHHASH]", -7, "geo", "O(N + log M): N members in the cells searched", "Members inside a circle or a box", "", (r, a) => geosearch(r, a, false));
  def("GEOSEARCHSTORE dest source FROMMEMBER member|FROMLONLAT lon lat BYRADIUS r unit|BYBOX w h unit [ASC|DESC] [COUNT n [ANY]] [STOREDIST]", -8, "geo", "O(N + log M): N members in the cells searched", "Keep the result of a search as a sorted set", "wm", (r, a) => geosearch(r, a, true));
}
