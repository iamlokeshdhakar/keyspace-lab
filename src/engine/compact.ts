/**
 * Two things that sit beside a plain hash or set in Redis 8.12: a shared list of field names
 * (compact hashes, t_hash.c) and an expiry time per field or member (t_hash.c, t_set.c).
 */
import { sdsNew } from "./sizes";

/** hashTemplate: the field names of a compact hash, stored once and shared by every key that has them. */
export interface HashTemplate {
  id: number;
  /** Shorter names first, then byte order, so a lookup can be a binary search (sdscmplen). */
  fields: string[];
}

export const TEMPLATE_STRUCT = 80;
export const compareFields = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
/** tmpl->mem_size: the struct, one pointer per name, and a string per name. */
export const templateBytes = (t: HashTemplate) => TEMPLATE_STRUCT + t.fields.length * 8 + t.fields.reduce((n, f) => n + sdsNew(f.length).bytes, 0);
export const sameFields = (a: string[], b: string[]) => a.length === b.length && a.every((f, i) => f === b[i]);

/** Expiry times by field or member, in Unix milliseconds. Names without one are absent. */
export type Ttls = Map<string, number>;

/** sizeof(listpackEx): the wrapper that lets the server find this key when something in it is due. */
export const LISTPACK_EX = 24;
/** What a hash table header grows by when members can expire, and what each expiring entry adds. */
export const DICT_EXPIRE_META = 32;
export const EXPIRE_META = 16;

/**
 * listpackExUpdateExpiry: entries are kept with the nearest expiry first and those without one last.
 * An entry moves only if its new time breaks that order.
 */
export function placeByExpiry<T>(items: T[], name: (x: T) => string, ttl: Ttls, i: number, when: number | null): void {
  const at = (x: T | undefined) => (x === undefined ? undefined : (ttl.get(name(x)) ?? Infinity));
  const n = name(items[i]);
  const next = when ?? Infinity;
  if ((ttl.get(n) ?? Infinity) !== next && ((at(items[i - 1]) ?? -Infinity) > next || (at(items[i + 1]) ?? Infinity) < next)) {
    const [x] = items.splice(i, 1);
    const to = when === null ? -1 : items.findIndex((y) => (at(y) as number) > next);
    items.splice(to === -1 ? items.length : to, 0, x);
  }
  if (when === null) ttl.delete(n);
  else ttl.set(n, when);
}
