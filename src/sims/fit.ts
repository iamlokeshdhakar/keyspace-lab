import { fitsEmbedded, kvobjBase, sizeClass } from "@/engine/sizes";

/** A checklist, not an oracle: each rule states a fact about the designs and the number or answer it rests on. */
export type Loss = "none" | "second" | "minutes" | "rebuild";
export type Ask = "key" | "planned" | "adhoc";
export interface Workload {
  /** Millions of items. */
  items: number;
  /** Bytes in one value. */
  bytes: number;
  /** Memory you would pay for, in GB. */
  ram: number;
  loss: Loss;
  ask: Ask;
  /** Changes must keep several records consistent with each other. */
  related: boolean;
  /** What the current database read takes, in ms. */
  dbMs: number;
  /** Share of items that get most of the reads, in percent. */
  hot: number;
}
export type Place = "database" | "cache" | "primary";
export interface Finding {
  ok: boolean;
  text: string;
}
export interface Verdict {
  place: Place;
  findings: Finding[];
  works: boolean;
}
const GB = 1e9;
/** A string key of about 20 bytes: the object with the key and the value, in one allocation or two, plus its slot in the main table. */
export function bytesPerItem(value: number): number {
  const base = kvobjBase(20, false);
  const slot = 8;
  if (fitsEmbedded(20, value)) return sizeClass(base + value + 4) + slot;
  return sizeClass(base) + sizeClass(value + (value < 256 ? 4 : value < 65536 ? 6 : 10)) + slot;
}
export const memoryGb = (w: Workload, share = 1) => (w.items * 1e6 * share * bytesPerItem(w.bytes)) / GB;
const gb = (n: number) => (n >= 100 ? `${Math.round(n).toLocaleString("en-US")} GB` : n >= 1 ? `${n.toFixed(1)} GB` : `${Math.max(1, Math.round(n * 1000))} MB`);

export function judge(w: Workload): Verdict[] {
  const all = memoryGb(w);
  const hot = memoryGb(w, w.hot / 100);
  // Room for the fork of a snapshot and for growth; the lab uses a flat quarter.
  const room = w.ram * 0.75;
  const database: Finding[] = [
    { ok: true, text: "It can hold very much data, answers new questions, and keeps confirmed data after a crash." },
    { ok: w.dbMs <= 5, text: w.dbMs <= 5 ? `It answers in ${w.dbMs} ms. A second system could hardly make that better.` : `Every read takes ${w.dbMs} ms, and the database has to do all of them.` },
  ];
  const cache: Finding[] = [
    { ok: hot <= room, text: `The popular ${w.hot}% needs about ${gb(hot)}. ${hot <= room ? "That fits." : `This server has room for ${gb(room)}.`}` },
    { ok: w.dbMs > 2, text: w.dbMs > 2 ? `When Redis has the answer, you save most of the ${w.dbMs} ms.` : `The database already answers in ${w.dbMs} ms. A cache would bring more work and almost no gain.` },
    { ok: true, text: "The real data stays in the database. If Redis loses its copy, no data is lost." },
  ];
  const primary: Finding[] = [
    { ok: all <= room, text: `All the data needs about ${gb(all)}. ${all <= room ? "That fits, and a quarter of the memory stays free." : `This server has room for ${gb(room)}, and Redis can't move old data to the disk.`}` },
    {
      ok: w.loss !== "none",
      text: { none: "No confirmed change may be lost. Redis can save every change to disk before it answers. But if the whole computer breaks, the copy on another server can still miss the last changes.", second: "You can accept losing about a second. The append-only file gives you that.", minutes: "You can accept losing some minutes. Snapshots are enough.", rebuild: "You can build the data again, so saving it is not even necessary." }[w.loss],
    },
    { ok: w.ask !== "adhoc", text: { key: "You always know the key, and that is how Redis finds data.", planned: "You know the questions, so you can keep an extra set or sorted set for each of them. Your program has to update it with every change.", adhoc: "Redis finds data only by key. For every new question you would have to build an extra list first." }[w.ask] },
    { ok: !w.related, text: w.related ? "Several records depend on each other. Redis doesn't check such rules and can't undo half-finished changes, so your own code would have to do it." : "The records don't depend on each other." },
  ];
  return [
    { place: "database", findings: database, works: true },
    { place: "cache", findings: cache, works: cache.every((f) => f.ok) },
    { place: "primary", findings: primary, works: primary.every((f) => f.ok) },
  ];
}
/** The database when it is quick enough. Otherwise the simplest design without a failing check. */
export function advice(w: Workload): Place {
  const [db, cache, primary] = judge(w);
  if (db.findings.every((f) => f.ok)) return "database";
  if (primary.works) return "primary";
  return cache.works ? "cache" : "database";
}
export const CASES: { id: string; name: string; w: Workload }[] = [
  { id: "catalog", name: "Product catalogue", w: { items: 2, bytes: 2000, ram: 4, loss: "none", ask: "adhoc", related: true, dbMs: 20, hot: 10 } },
  { id: "sessions", name: "Login sessions", w: { items: 5, bytes: 300, ram: 8, loss: "minutes", ask: "key", related: false, dbMs: 6, hot: 40 } },
  { id: "board", name: "Live leaderboard", w: { items: 10, bytes: 16, ram: 8, loss: "second", ask: "planned", related: false, dbMs: 40, hot: 5 } },
  { id: "ledger", name: "Payments ledger", w: { items: 200, bytes: 500, ram: 64, loss: "none", ask: "adhoc", related: true, dbMs: 4, hot: 2 } },
  { id: "events", name: "Ten years of events", w: { items: 5000, bytes: 200, ram: 64, loss: "second", ask: "adhoc", related: false, dbMs: 30, hot: 30 } },
];
