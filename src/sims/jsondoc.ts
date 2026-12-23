/**
 * A small JSON document store with a real subset of JSONPath, and the cost of one change made three
 * ways: as a JSON command, as GET and SET of a whole string, and as hash commands on flattened fields.
 * The commands follow the RedisJSON docs pages for JSON.SET, JSON.GET, JSON.NUMINCRBY,
 * JSON.ARRAPPEND and JSON.DEL with `$` paths. RedisJSON propagates its write commands verbatim
 * (replicate_verbatim); Redis rewrites HINCRBYFLOAT as HSETEX ... KEEPTTL FIELDS 1 field value
 * (hincrbyfloatCommand in t_hash.c).
 */
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type Loc = (string | number)[];
type Step = { t: "child"; name: string } | { t: "idx"; i: number } | { t: "wild" } | { t: "desc"; name: string | null };

const isObj = (v: Json | undefined): v is { [k: string]: Json } => typeof v === "object" && v !== null && !Array.isArray(v);
const NAME = /^[A-Za-z_][\w-]*/;

/** Parses `$`, `.name`, `['name']`, `[n]`, `[*]`, `.*`, `..name` and `..*`. Returns an error text otherwise. */
export function parsePath(p: string): Step[] | string {
  if (!p.startsWith("$")) return "the path must start with $";
  const out: Step[] = [];
  let i = 1;
  while (i < p.length) {
    const rest = p.slice(i);
    if (rest.startsWith("..")) {
      const r = rest.slice(2);
      if (r.startsWith("*")) {
        out.push({ t: "desc", name: null });
        i += 3;
      }
      else {
        const m = NAME.exec(r);
        if (!m) return `expected a name after .. at ${i}`;
        out.push({ t: "desc", name: m[0] });
        i += 2 + m[0].length;
      }
    } else if (rest.startsWith(".")) {
      const r = rest.slice(1);
      if (r.startsWith("*")) {
        out.push({ t: "wild" });
        i += 2;
      }
      else {
        const m = NAME.exec(r);
        if (!m) return `expected a name after . at ${i}`;
        out.push({ t: "child", name: m[0] });
        i += 1 + m[0].length;
      }
    } else if (rest.startsWith("[")) {
      const m = /^\[\s*(?:'([^']*)'|"([^"]*)"|(\*)|(-?\d+))\s*\]/.exec(rest);
      if (!m) return `this lab knows ['name'], [0] and [*], but not ${rest}`;
      if (m[3]) out.push({ t: "wild" });
      else if (m[4] !== undefined) out.push({ t: "idx", i: Number(m[4]) });
      else out.push({ t: "child", name: m[1] ?? m[2] });
      i += m[0].length;
    } else return `unexpected ${rest[0]} at ${i}`;
  }
  return out;
}

export const at = (doc: Json, loc: Loc): Json | undefined =>
  loc.reduce<Json | undefined>((v, k) => (Array.isArray(v) && typeof k === "number" ? v[k] : isObj(v) && typeof k === "string" && Object.hasOwn(v, k) ? v[k] : undefined), doc);

const children = (v: Json | undefined, loc: Loc): Loc[] =>
  Array.isArray(v) ? v.map((_, i) => [...loc, i]) : isObj(v) ? Object.keys(v).map((k) => [...loc, k]) : [];
function descendants(doc: Json, loc: Loc): Loc[] {
  return [loc, ...children(at(doc, loc), loc).flatMap((c) => descendants(doc, c))];
}

/** Every location the path selects, in document order. */
export function evaluate(doc: Json, steps: Step[]): Loc[] {
  let locs: Loc[] = [[]];
  for (const s of steps) {
    locs = locs.flatMap((loc) => {
      const v = at(doc, loc);
      if (s.t === "child") return isObj(v) && Object.hasOwn(v, s.name) ? [[...loc, s.name]] : [];
      if (s.t === "idx") {
        if (!Array.isArray(v)) return [];
        const i = s.i < 0 ? v.length + s.i : s.i;
        return i >= 0 && i < v.length ? [[...loc, i]] : [];
      }
      if (s.t === "wild") return children(v, loc);
      return descendants(doc, loc).flatMap((d) => (s.name === null ? children(at(doc, d), d) : isObj(at(doc, d)) && Object.hasOwn(at(doc, d) as object, s.name) ? [[...d, s.name]] : []));
    });
  }
  return locs;
}

/** A copy of doc with f applied at loc. f returning undefined removes the member or element. */
function update(doc: Json, loc: Loc, f: (v: Json | undefined) => Json | undefined): Json | undefined {
  if (!loc.length) return f(doc);
  const [k, ...rest] = loc;
  if (Array.isArray(doc) && typeof k === "number") {
    const nv = update(doc[k], rest, f);
    return nv === undefined ? doc.filter((_, i) => i !== k) : doc.map((x, i) => (i === k ? nv : x));
  }
  if (isObj(doc) && typeof k === "string") {
    const nv = update(doc[k], rest, f);
    const copy = { ...doc };
    if (nv === undefined) delete copy[k];
    else copy[k] = nv;
    return copy;
  }
  return doc;
}

export const ser = (v: Json | undefined) => (v === undefined ? "null" : JSON.stringify(v));
export const respLen = (args: string[]) => `*${args.length}\r\n`.length + args.reduce((n, a) => n + `$${utf8(a)}\r\n`.length + utf8(a) + 2, 0);
const bulk = (s: string | null) => (s === null ? 5 : `$${utf8(s)}\r\n`.length + utf8(s) + 2);
const utf8 = (s: string) => new TextEncoder().encode(s).length;

export interface Cost {
  label: string;
  commands: string[];
  wire: number;
  changed: number;
  logged: number;
}
export interface JsonResult {
  doc: Json | undefined;
  reply: string;
  error: boolean;
  costs: Cost[] | null;
}

/** Runs one JSON.* command against the document held in `doc` (undefined: no key). */
export function jsonExec(doc: Json | undefined, argv: string[]): JsonResult {
  const fail = (m: string): JsonResult => ({ doc, reply: `(error) ERR ${m}`, error: true, costs: null });
  const none = (reply: string): JsonResult => ({ doc, reply, error: false, costs: null });
  const [cmd = "", key = "", path = "$", ...vals] = argv;
  const name = cmd.toUpperCase();
  if (!["JSON.SET", "JSON.GET", "JSON.NUMINCRBY", "JSON.ARRAPPEND", "JSON.DEL"].includes(name)) return fail("this lab knows only JSON.SET, JSON.GET, JSON.NUMINCRBY, JSON.ARRAPPEND and JSON.DEL");
  if (!key) return fail(`wrong number of arguments for '${cmd.toLowerCase()}' command`);
  const steps = parsePath(path);
  if (typeof steps === "string") return fail(steps);
  const parsed = vals.map(parseValue);
  const bad = parsed.find((x) => !x.ok);
  if (bad && !bad.ok) return fail(bad.error);
  const values = parsed.map((x) => (x.ok ? x.v : null));
  if (name === "JSON.GET") return none(doc === undefined ? "(nil)" : `"[${evaluate(doc, steps).map((l) => ser(at(doc, l))).join(",")}]"`);
  if (name === "JSON.SET") {
    if (values.length !== 1) return fail("wrong number of arguments for 'json.set' command");
    const v = values[0];
    if (doc === undefined) return steps.length ? fail("new objects must be created at the root") : done(doc, v, argv, [[]], "OK", 5);
    let locs = evaluate(doc, steps);
    if (!locs.length) {
      const last = steps[steps.length - 1];
      if (last?.t !== "child") return none("(nil)");
      locs = evaluate(doc, steps.slice(0, -1)).filter((l) => isObj(at(doc, l))).map((l) => [...l, last.name]);
      if (!locs.length) return none("(nil)");
    }
    return done(doc, locs.reduce<Json | undefined>((d, l) => update(d as Json, l, () => v), doc), argv, locs, "OK", 5);
  }
  if (doc === undefined) return name === "JSON.DEL" ? none("(integer) 0") : fail("could not perform this operation on a key that doesn't exist");
  const locs = evaluate(doc, steps);
  if (name === "JSON.NUMINCRBY") {
    const n = typeof values[0] === "number" ? values[0] : NaN;
    if (values.length !== 1 || !Number.isFinite(n)) return fail("expected a number");
    const nums = locs.filter((l) => typeof at(doc, l) === "number");
    const out = locs.map((l) => (typeof at(doc, l) === "number" ? String((at(doc, l) as number) + n) : "null"));
    const text = `[${out.join(",")}]`;
    return done(doc, nums.reduce<Json | undefined>((d, l) => update(d as Json, l, (x) => (x as number) + n), doc), argv, nums, `"${text}"`, bulk(text), n);
  }
  if (name === "JSON.ARRAPPEND") {
    if (!values.length) return fail("wrong number of arguments for 'json.arrappend' command");
    const arrs = locs.filter((l) => Array.isArray(at(doc, l)));
    const out = locs.map((l) => { const v = at(doc, l); return Array.isArray(v) ? `(integer) ${v.length + values.length}` : "(nil)"; });
    const bytes = `*${locs.length}\r\n`.length + out.reduce((s, x) => s + (x === "(nil)" ? 5 : x.length - 7), 0);
    return done(doc, arrs.reduce<Json | undefined>((d, l) => update(d as Json, l, (x) => [...(x as Json[]), ...values]), doc), argv, arrs, out.map((x, i) => `${i + 1}) ${x}`).join("\n") || "(empty array)", bytes);
  }
  // JSON.DEL: remove the deepest and the last first, so earlier locations stay valid. An emptied root deletes the key.
  const order = [...locs].sort((a, b) => b.length - a.length || Number(b.at(-1)) - Number(a.at(-1)) || 0);
  let next = order.reduce<Json | undefined>((d, l) => (l.length && d !== undefined ? update(d, l, () => undefined) : undefined), doc);
  if (locs.length && next !== undefined && (Array.isArray(next) ? !next.length : isObj(next) && !Object.keys(next).length)) next = undefined;
  return done(doc, next, argv, locs, `(integer) ${locs.length}`, `:${locs.length}\r\n`.length);
}

type Parsed = { ok: true; v: Json } | { ok: false; error: string };
function parseValue(s: string): Parsed {
  try {
    return { ok: true, v: JSON.parse(s) as Json };
  } catch {
    return { ok: false, error: `expected a JSON value, got ${s}. Put a text in double quotes, and all of it in single quotes: '"blue"'` };
  }
}

function done(before: Json | undefined, after: Json | undefined, argv: string[], locs: Loc[], reply: string, replyBytes: number, incr?: number): JsonResult {
  if (!locs.length) return { doc: before, reply, error: false, costs: null };
  return { doc: after, reply, error: false, costs: costs(before, after, argv, locs, replyBytes, incr) };
}

/** The document as hash fields: nested objects become dotted names, arrays and scalars are values. */
export function flatten(v: Json | undefined, prefix = ""): Record<string, string> {
  if (v === undefined) return {};
  if (isObj(v) && (prefix === "" || Object.keys(v).length)) return Object.assign({}, ...Object.entries(v).map(([k, x]) => flatten(x, prefix ? `${prefix}.${k}` : k)));
  return { [prefix || "$"]: typeof v === "string" ? v : ser(v) };
}

/** The hash field that holds a location: object members by dotted name, up to the first array index. */
export function fieldOf(loc: Loc): string {
  const i = loc.findIndex((k) => typeof k === "number");
  return (i < 0 ? loc : loc.slice(0, i)).join(".") || "$";
}

function costs(before: Json | undefined, after: Json | undefined, argv: string[], locs: Loc[], replyBytes: number, incr?: number): Cost[] {
  const key = argv[1];
  const name = argv[0].toUpperCase();
  const changed =
    name === "JSON.DEL" ? 0 : name === "JSON.ARRAPPEND" ? argv.slice(3).reduce((n, a) => n + utf8(ser(JSON.parse(a) as Json)), 0) * locs.length : locs.reduce((n, l) => n + utf8(ser(at(after as Json, l))), 0);
  const json: Cost = { label: "JSON", commands: [argv.join(" ")], wire: respLen(argv) + replyBytes, changed, logged: respLen(argv) };
  const text = after === undefined ? null : ser(after);
  const sArgv = text === null ? ["DEL", key] : ["SET", key, text];
  const string: Cost = {
    label: "One string",
    commands: [`GET ${key}`, text === null ? `DEL ${key}` : `SET ${key} <${utf8(text)} bytes>`],
    wire: respLen(["GET", key]) + bulk(ser(before)) + respLen(sArgv) + (text === null ? 4 : 5),
    changed: text === null ? 0 : utf8(text),
    logged: respLen(sArgv),
  };
  const a = flatten(before);
  const b = flatten(after);
  const set = Object.keys(b).filter((f) => a[f] !== b[f]);
  const del = Object.keys(a).filter((f) => !(f in b));
  const cmds: string[] = [];
  let wire = 0;
  let logged = 0;
  const add = (args: string[], show: string, reply: number, logs = args) => {
    cmds.push(show);
    wire += respLen(args) + reply;
    logged += logs.length ? respLen(logs) : 0;
  };
  if (after === undefined) add(["DEL", key], `DEL ${key}`, 4);
  else if (incr !== undefined && set.length === 1 && !del.length && set[0] === fieldOf(locs[0]) && a[set[0]] !== undefined && !Number.isNaN(Number(a[set[0]]))) {
    const f = set[0];
    const int = Number.isInteger(incr) && Number.isInteger(Number(a[f]));
    const args = [int ? "HINCRBY" : "HINCRBYFLOAT", key, f, String(incr)];
    // HINCRBYFLOAT reaches the AOF and replicas as HSETEX with the final value.
    add(args, args.join(" "), int ? `:${b[f]}\r\n`.length : bulk(b[f]), int ? args : ["HSETEX", key, "KEEPTTL", "FIELDS", "1", f, b[f]]);
  } else {
    // A field that holds a serialized array has to be read before it can be rewritten.
    for (const f of set.filter((f) => a[f]?.startsWith("["))) add(["HGET", key, f], `HGET ${key} ${f}`, bulk(a[f]), []);
    if (set.length) add(["HSET", key, ...set.flatMap((f) => [f, b[f]])], `HSET ${key} ${set.map((f) => `${f} ${short(b[f])}`).join(" ")}`, 4);
    if (del.length) add(["HDEL", key, ...del], `HDEL ${key} ${del.join(" ")}`, 4);
  }
  return [json, string, { label: "A hash", commands: cmds, wire, changed: set.reduce((n, f) => n + utf8(b[f]), 0), logged }];
}
const short = (s: string) => (s.length > 24 ? `<${utf8(s)} bytes>` : s.includes(" ") ? `"${s}"` : s);
