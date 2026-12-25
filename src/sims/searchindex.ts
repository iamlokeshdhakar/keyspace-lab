/**
 * How an index follows the keys: old keys are read in the background, a write changes the index at once, a deleted document is
 * only marked, and a change is a delete plus a new document. This follows the documentation of Redis Search (indexing, design, gc).
 */
import { STOPWORDS, tokenize } from "./search";

export interface Product {
  key: string;
  title: string;
  category: string;
}
export interface DocRow {
  /** The internal number, counted up as documents arrive. */
  n: number;
  key: string;
  gone: boolean;
}
export interface IndexState {
  /** All hashes on the server, also those that the index doesn't follow. */
  hashes: Product[];
  created: boolean;
  /** Keys that the background scan still has to read. */
  waiting: string[];
  table: DocRow[];
  /** From a word or a {tag} to the numbers in its list. */
  lists: Record<string, number[]>;
  next: number;
  log: { text: string; kind: "info" | "good" | "bad" }[];
}
export type IndexAction = { type: "create" } | { type: "scan" } | { type: "set"; product: Product } | { type: "del"; key: string } | { type: "gc" } | { type: "reset" };

export const PREFIX = "p:";
export const START: Product[] = [
  { key: "p:1", title: "wireless keyboard", category: "office" },
  { key: "p:2", title: "wireless speaker", category: "audio" },
  { key: "p:3", title: "lamp for the office", category: "home" },
];
export const NEW: Product = { key: "p:4", title: "wireless mouse", category: "office" };
export const CHANGED: Product = { key: "p:2", title: "party speaker", category: "audio" };
export const OTHER: Product = { key: "user:1", title: "wireless fan", category: "person" };

export const initIndex = (): IndexState => ({
  hashes: START,
  created: false,
  waiting: [],
  table: [],
  lists: {},
  next: 1,
  log: [{ text: "Three products are in Redis. There is no index yet.", kind: "info" }],
});

/** The lists that one product belongs to. */
export const entriesOf = (p: Product) => [...new Set(tokenize(p.title).filter((w) => !STOPWORDS.has(w))), `{${p.category}}`];
const rowOf = (s: IndexState, key: string) => s.table.find((r) => r.key === key && !r.gone);

function add(s: IndexState, p: Product): IndexState {
  const lists = { ...s.lists };
  for (const e of entriesOf(p)) lists[e] = [...(lists[e] ?? []), s.next];
  return { ...s, lists, table: [...s.table, { n: s.next, key: p.key, gone: false }], next: s.next + 1, waiting: s.waiting.filter((k) => k !== p.key) };
}
const mark = (s: IndexState, key: string): IndexState => ({ ...s, table: s.table.map((r) => (r.key === key ? { ...r, gone: true } : r)) });
const say = (s: IndexState, text: string, kind: "info" | "good" | "bad" = "info"): IndexState => ({ ...s, log: [...s.log, { text, kind }] });

export function indexReducer(s: IndexState, a: IndexAction): IndexState {
  switch (a.type) {
    case "reset":
      return initIndex();
    case "create": {
      if (s.created) return s;
      const waiting = s.hashes.filter((h) => h.key.startsWith(PREFIX)).map((h) => h.key);
      return say({ ...s, created: true, waiting }, `FT.CREATE answered OK at once. ${waiting.length} old ${waiting.length === 1 ? "key waits" : "keys wait"} for the scan in the background.`, "good");
    }
    case "scan": {
      const key = s.waiting[0];
      const p = s.hashes.find((h) => h.key === key);
      if (!p) return s;
      const lists = entriesOf(p);
      return say(add(s, p), `The scan read ${key} and gave it number ${s.next}. New entries in ${lists.length} lists: ${lists.join(", ")}.`);
    }
    case "set": {
      const p = a.product;
      const old = s.hashes.find((h) => h.key === p.key);
      const hashes = old ? s.hashes.map((h) => (h.key === p.key ? p : h)) : [...s.hashes, p];
      const t = { ...s, hashes };
      if (!s.created) return say(t, `HSET ${p.key}: the hash is stored. There is no index that could notice it.`);
      if (!p.key.startsWith(PREFIX)) return say(t, `HSET ${p.key}: stored, but the index ignores it, because the name doesn't start with ${PREFIX}`);
      const row = rowOf(s, p.key);
      const lists = entriesOf(p);
      return say(add(row ? mark(t, p.key) : t, p), `HSET ${p.key}: ${row ? `number ${row.n} is marked as deleted, and the product gets number ${s.next}` : `the product gets number ${s.next}`}. New entries in ${lists.length} lists. Then the reply goes out.`, "good");
    }
    case "del": {
      if (!s.hashes.some((h) => h.key === a.key)) return say(s, `DEL ${a.key}: 0, the key isn't there.`);
      const row = rowOf(s, a.key);
      const t = { ...s, hashes: s.hashes.filter((h) => h.key !== a.key), waiting: s.waiting.filter((k) => k !== a.key) };
      return say(row ? mark(t, a.key) : t, row ? `DEL ${a.key}: number ${row.n} is only marked as deleted. Its entries are still in the lists.` : `DEL ${a.key}: the hash is gone. It was not in the index.`);
    }
    case "gc": {
      const gone = new Set(s.table.filter((r) => r.gone).map((r) => r.n));
      const n = garbage(s);
      const lists = Object.fromEntries(Object.entries(s.lists).map(([w, ns]) => [w, ns.filter((x) => !gone.has(x))] as const).filter(([, ns]) => ns.length));
      return say({ ...s, lists, table: s.table.filter((r) => !r.gone) }, n ? `The cleaner removed ${n} old entries from the lists.` : "The cleaner found nothing to remove.", n ? "good" : "info");
    }
  }
}
export const entries = (s: IndexState) => Object.values(s.lists).reduce((n, l) => n + l.length, 0);
export function garbage(s: IndexState): number {
  const gone = new Set(s.table.filter((r) => r.gone).map((r) => r.n));
  return Object.values(s.lists).reduce((n, l) => n + l.filter((x) => gone.has(x)).length, 0);
}
/** The keys that a search for one word returns: documents that are marked as deleted are skipped. */
export const find = (s: IndexState, word: string) => (s.lists[word] ?? []).flatMap((n) => s.table.filter((r) => r.n === n && !r.gone).map((r) => r.key));
/** How much of the old data is in the index, as FT.INFO reports it: 1 means all. */
export const percentIndexed = (s: IndexState) => {
  const all = s.hashes.filter((h) => h.key.startsWith(PREFIX)).length;
  return all ? (all - s.waiting.length) / all : 1;
};
