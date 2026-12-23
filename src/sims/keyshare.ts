/** Three ways to share keys between servers without asking anybody, and what a new server costs. */
import { crc16, keySlot, SLOTS } from "./cluster";

export type Way = "modulo" | "ring" | "slots";
export const KEYS = 1000;
const names = Array.from({ length: KEYS }, (_, i) => `user:${i + 1}`);
/** A mixer on top of CRC16, so that similar names land far from each other. */
function hash32(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}
/** Every server stands at this many places on the ring. */
export const POINTS = 160;
function ring(servers: number) {
  const points: [number, number][] = [];
  for (let s = 0; s < servers; s++) for (let p = 0; p < POINTS; p++) points.push([hash32(`server${s}-${p}`), s]);
  return points.sort((a, b) => a[0] - b[0]);
}
/** Slots per server after growing one server at a time from three. Each new one takes an equal part from the others. */
function slotOwners(servers: number): number[] {
  const own = Array.from({ length: SLOTS }, (_, i) => Math.min(2, Math.floor((i * 3) / SLOTS)));
  for (let n = 4; n <= servers; n++) {
    const want = Math.floor(SLOTS / n);
    const count = Array.from({ length: n - 1 }, (_, s) => own.filter((o) => o === s).length);
    for (let i = 0; i < SLOTS; i++) if (count[own[i]] > want + (own[i] < SLOTS % n ? 1 : 0)) {
      count[own[i]]--;
      own[i] = n - 1;
    }
  }
  return own;
}
export function owners(way: Way, servers: number): number[] {
  if (way === "modulo") return names.map((k) => crc16(k) % servers);
  if (way === "slots") {
    const own = slotOwners(servers);
    return names.map((k) => own[keySlot(k)]);
  }
  const r = ring(servers);
  return names.map((k) => {
    const h = hash32(k);
    return (r.find(([at]) => at >= h) ?? r[0])[1];
  });
}
export const counts = (own: number[], servers: number) => Array.from({ length: servers }, (_, s) => own.filter((o) => o === s).length);
export const moved = (way: Way, from: number, to: number) => {
  const a = owners(way, from);
  const b = owners(way, to);
  return a.filter((x, i) => x !== b[i]).length;
};
/** Open connections on each server: every copy of the program has a pool for every server. */
export const connections = (programs: number, pool: number) => programs * pool;
