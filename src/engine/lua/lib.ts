import type { Interp } from "./run";
import { decodeJson, encodeJson } from "./json";
import { argCheck, match, type Match } from "./patterns";
import { ArgError, CJSON_NULL, fmtG, LuaError, LuaTable, toI64, toNum, toStr, truthy, typeOf, type LuaFn, type LuaValue } from "./values";

export const native = (fn: LuaFn["fn"]): LuaFn => ({ lua: false, fn });
type Lib = Record<string, LuaValue | ((a: LuaValue[]) => LuaValue[])>;
export function library(entries: Lib): LuaTable {
  const t = new LuaTable();
  for (const [k, v] of Object.entries(entries)) t.set(k, typeof v === "function" ? native(v) : v);
  t.readonly = true;
  return t;
}

const got = (a: LuaValue[], i: number) => (i < a.length ? typeOf(a[i]) : "no value");
const wrong = (a: LuaValue[], i: number, want: string): never => {
  throw new ArgError(i + 1, `${want} expected, got ${got(a, i)}`);
};
const any = (a: LuaValue[]): LuaValue => {
  if (!a.length) throw new ArgError(1, "value expected");
  return a[0];
};
const str = (a: LuaValue[], i: number): string => toStr(a[i]) ?? wrong(a, i, "string");
const num = (a: LuaValue[], i: number): number => toNum(a[i]) ?? wrong(a, i, "number");
/** luaL_checkinteger: a C cast, so 2.9 becomes 2. */
const int = (a: LuaValue[], i: number, def?: number): number => (def !== undefined && a[i] === undefined ? def : Math.trunc(num(a, i)));
const tab = (a: LuaValue[], i: number): LuaTable => (a[i] instanceof LuaTable ? (a[i] as LuaTable) : wrong(a, i, "table"));

/** What the interpreter knows about but doesn't run, so the message is honest. */
const NOT_HERE = ["setmetatable", "getmetatable", "coroutine", "loadstring", "load", "xpcall", "collectgarbage", "gcinfo", "struct", "cmsgpack", "os", "_G"];

/** lrand48 from rand.c, with the state a server starts with. It isn't seeded again, so a restart repeats the sequence. */
export class Rand48 {
  private x = 0x1234abcd330en;
  seed(n: number): void {
    this.x = (BigInt(Math.trunc(n) >>> 0) << 16n) | 0x330en;
  }
  next(): number {
    this.x = (this.x * 0x5deece66dn + 0xbn) & 0xffffffffffffn;
    return Number(this.x >> 17n);
  }
}

export function installLibraries(vm: Interp, rand: Rand48): void {
  const G = vm.globals;
  const fail = (m: string): never => vm.error(m);
  /** An error raised while a library function runs has no position in front. */
  const plain = (m: string): never => {
    throw vm.raise(new LuaError(m));
  };
  const callFn = (f: LuaValue, args: LuaValue[]): LuaValue[] => (typeOf(f) === "function" ? (f as LuaFn).fn(args) : plain(`attempt to call a ${typeOf(f)} value`));

  /* ---------------------------------------------------------------- base */
  const show = (v: LuaValue): string => {
    if (v === undefined) return "nil";
    if (typeof v === "boolean") return String(v);
    if (typeof v === "string" || typeof v === "number") return toStr(v) as string;
    if (v === CJSON_NULL) return "userdata: (nil)";
    return `${typeOf(v)}: 0x${addressOf(v as object)}`;
  };
  const base: Record<string, LuaFn["fn"]> = {
    tostring: (a) => [show(any(a))],
    tonumber: (a) => {
      any(a);
      const b = int(a, 1, 10);
      if (b === 10) return [toNum(a[0])];
      argCheck(b >= 2 && b <= 36, 2, "base out of range");
      const s = str(a, 0).trim().toLowerCase();
      const n = /^[0-9a-z]+$/.test(s) && [...s].every((c) => parseInt(c, 36) < b) ? parseInt(s, b) : undefined;
      return [n];
    },
    type: (a) => [typeOf(any(a))],
    error: (a) => {
      const level = int(a, 1, 1);
      throw vm.raise(new LuaError(typeof a[0] === "string" && level > 0 ? vm.where(level) + a[0] : a[0]));
    },
    assert: (a) => {
      if (truthy(any(a))) return a;
      return fail(toStr(a[1]) ?? "assertion failed!");
    },
    // Redis replaces pcall: an error table comes back as its message (luaRedisPcall).
    pcall: (a) => {
      any(a);
      const depth = vm.lines.length;
      try {
        return [true, ...callFn(a[0], a.slice(1))];
      } catch (e) {
        vm.lines.length = depth;
        if (e instanceof ArgError) return [false, `bad argument #${e.arg} to '?' (${e.message})`];
        if (!(e instanceof LuaError)) throw e;
        const v = e.value;
        const msg = v instanceof LuaTable ? v.get("err") : undefined;
        return [false, msg ?? v];
      }
    },
    select: (a) => {
      if (a[0] === "#") return [a.length - 1];
      const n = int(a, 0);
      const i = n < 0 ? a.length + n : n;
      argCheck(i >= 1, 1, "index out of range");
      return a.slice(i);
    },
    unpack: (a) => {
      const t = tab(a, 0);
      const from = int(a, 1, 1);
      const to = int(a, 2, t.length());
      if (to - from >= 8000) fail("too many results to unpack");
      return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => t.get(from + i));
    },
    next: (a) => {
      const t = tab(a, 0);
      const keys = t.keys();
      const i = a[1] === undefined ? 0 : keys.indexOf(a[1]) + 1;
      if (a[1] !== undefined && i === 0) fail("invalid key to 'next'");
      return i < keys.length ? [keys[i], t.get(keys[i])] : [undefined];
    },
    pairs: (a) => {
      const t = tab(a, 0);
      const keys = t.keys();
      let i = 0;
      const step = native(() => {
        while (i < keys.length) {
          const k = keys[i++];
          const v = t.get(k);
          if (v !== undefined) return [k, v];
        }
        return [undefined];
      });
      return [step, t, undefined];
    },
    ipairs: (a) => [
      native(([t, i]) => {
        const n = (i as number) + 1;
        const v = (t as LuaTable).get(n);
        return v === undefined ? [undefined] : [n, v];
      }),
      tab(a, 0),
      0,
    ],
    rawequal: (a) => [a[0] === a[1]],
    rawget: (a) => [tab(a, 0).get(a[1])],
    rawset: (a) => {
      const t = tab(a, 0);
      if (t.readonly) fail("Attempt to modify a readonly table");
      t.set(a[1], a[2]);
      return [t];
    },
  };
  for (const [k, f] of Object.entries(base)) G.set(k, native(f));
  G.set("_VERSION", "Lua 5.1");

  /* -------------------------------------------------------------- string */
  const where = (s: string, i: number) => (i >= 0 ? i : Math.max(0, s.length + i + 1));
  const patternFail = (m: string): never => fail(m);
  const captures = (s: string, m: Match, whole = true): LuaValue[] => (m.caps.length || !whole ? m.caps : [s.slice(m.from, m.to)]);
  const find = (a: LuaValue[], wantPos: boolean): LuaValue[] => {
    const s = str(a, 0);
    const p = str(a, 1);
    const init = Math.min(Math.max(where(s, int(a, 2, 1)) - 1, 0), s.length);
    if (wantPos && (truthy(a[3]) || !/[\^$*+?.([%-]/.test(p))) {
      const i = s.indexOf(p, init);
      return i === -1 ? [undefined] : [i + 1, i + p.length];
    }
    const m = match(s, p, init, patternFail);
    if (!m) return [undefined];
    return wantPos ? [m.from + 1, m.to, ...m.caps] : captures(s, m);
  };
  const strings = library({
    len: (a) => [str(a, 0).length],
    sub: (a) => {
      const s = str(a, 0);
      const from = Math.max(1, where(s, int(a, 1)));
      const to = Math.min(s.length, where(s, int(a, 2, -1)));
      return [from <= to ? s.slice(from - 1, to) : ""];
    },
    upper: (a) => [str(a, 0).replace(/[a-z]+/g, (x) => x.toUpperCase())],
    lower: (a) => [str(a, 0).replace(/[A-Z]+/g, (x) => x.toLowerCase())],
    rep: (a) => {
      const s = str(a, 0);
      const n = Math.max(0, int(a, 1));
      if (s.length * n > 1_000_000) fail("LAB strings are limited to 1 MB here");
      return [s.repeat(n)];
    },
    reverse: (a) => [[...str(a, 0)].reverse().join("")],
    byte: (a) => {
      const s = str(a, 0);
      const from = where(s, int(a, 1, 1));
      const to = Math.min(s.length, where(s, int(a, 2, from)));
      const out: number[] = [];
      for (let i = Math.max(1, from); i <= to; i++) out.push(s.charCodeAt(i - 1));
      return out;
    },
    char: (a) => [
      a
        .map((_, i) => {
          const c = int(a, i);
          argCheck(c >= 0 && c <= 255, i + 1, "invalid value");
          return String.fromCharCode(c);
        })
        .join(""),
    ],
    find: (a) => find(a, true),
    match: (a) => find(a, false),
    gmatch: (a) => {
      const s = str(a, 0);
      const p = str(a, 1);
      let at = 0;
      return [
        native(() => {
          if (at > s.length) return [undefined];
          const m = match(s, p, at, patternFail);
          if (!m) return [undefined];
          at = m.to === m.from ? m.to + 1 : m.to;
          return captures(s, m);
        }),
      ];
    },
    gsub: (a) => {
      const s = str(a, 0);
      const p = str(a, 1);
      const r = a[2];
      if (typeof r !== "string" && typeof r !== "number" && !(r instanceof LuaTable) && typeOf(r) !== "function") throw new ArgError(3, "string/function/table expected");
      const max = int(a, 3, s.length + 1);
      let out = "";
      let at = 0;
      let n = 0;
      while (n < max) {
        // One place at a time, as str_gsub does: try here, or copy a byte.
        const m = match(s, p[0] === "^" ? p : `^${p}`, at, patternFail);
        if (m) {
          n++;
          const text = s.slice(m.from, m.to);
          const caps = captures(s, m);
          let v: LuaValue;
          if (r instanceof LuaTable) v = r.get(caps[0]);
          else if (typeOf(r) === "function") v = (r as LuaFn).fn(caps)[0];
          else
            v = (toStr(r) as string).replace(/%([\s\S]?)/g, (_, c: string) => {
              if (c === "0") return text;
              if (!/\d/.test(c)) return c;
              const cap = caps[Number(c) - 1];
              return cap === undefined ? fail("invalid capture index") : (toStr(cap) as string);
            });
          if (!truthy(v)) out += text;
          else out += toStr(v) ?? fail(`invalid replacement value (a ${typeOf(v)})`);
        }
        if (m && m.to > at) at = m.to;
        else if (at < s.length) out += s[at++];
        else break;
        if (p[0] === "^") break;
      }
      return [out + s.slice(at), n];
    },
    format: (a) => [format(a, fail)],
  });
  G.set("string", strings);
  vm.strings = strings;

  /* --------------------------------------------------------------- table */
  G.set(
    "table",
    library({
      insert: (a) => {
        const t = tab(a, 0);
        const n = t.length() + 1;
        if (a.length === 2) t.set(n, a[1]);
        else if (a.length === 3) {
          const at = int(a, 1);
          for (let i = Math.max(n, at); i > at; i--) t.set(i, t.get(i - 1));
          t.set(at, a[2]);
        } else fail("wrong number of arguments to 'insert'");
        return [];
      },
      remove: (a) => {
        const t = tab(a, 0);
        const n = t.length();
        const at = int(a, 1, n);
        if (!(at >= 1 && at <= n)) return [];
        const v = t.get(at);
        for (let i = at; i < n; i++) t.set(i, t.get(i + 1));
        t.set(n, undefined);
        return [v];
      },
      concat: (a) => {
        const t = tab(a, 0);
        const sep = a[1] === undefined ? "" : str(a, 1);
        const from = int(a, 2, 1);
        const to = int(a, 3, t.length());
        const out: string[] = [];
        for (let i = from; i <= to; i++) out.push(toStr(t.get(i)) ?? fail(`invalid value (${typeOf(t.get(i))}) at index ${i} in table for 'concat'`));
        return [out.join(sep)];
      },
      sort: (a) => {
        const t = tab(a, 0);
        const n = t.length();
        const less = (x: LuaValue, y: LuaValue) => (a[1] === undefined ? vm.less(x, y, false, "") : truthy(callFn(a[1], [x, y])[0]));
        const items = Array.from({ length: n }, (_, i) => t.get(i + 1));
        // Wrapped, because JavaScript never passes undefined to a comparison.
        const sorted = items.map((v) => ({ v })).sort((x, y) => (less(x.v, y.v) ? -1 : less(y.v, x.v) ? 1 : 0));
        sorted.forEach((x, i) => t.set(i + 1, x.v));
        return [];
      },
      getn: (a) => [tab(a, 0).length()],
      maxn: (a) => [tab(a, 0).keys().reduce<number>((m, k) => (typeof k === "number" && k > m ? k : m), 0)],
    }),
  );

  /* ---------------------------------------------------------------- math */
  const m1 = (f: (n: number) => number) => (a: LuaValue[]) => [f(num(a, 0))];
  const pick = (f: (...n: number[]) => number) => (a: LuaValue[]) => [f(num(a, 0), ...a.slice(1).map((_, i) => num(a, i + 1)))];
  G.set(
    "math",
    library({
      floor: m1(Math.floor), ceil: m1(Math.ceil), abs: m1(Math.abs), sqrt: m1(Math.sqrt), exp: m1(Math.exp), log: m1(Math.log), log10: m1(Math.log10), sin: m1(Math.sin), cos: m1(Math.cos), tan: m1(Math.tan),
      max: pick(Math.max), min: pick(Math.min),
      pow: (a) => [num(a, 0) ** num(a, 1)],
      fmod: (a) => [num(a, 0) % num(a, 1)],
      mod: (a) => [num(a, 0) % num(a, 1)],
      modf: (a) => [Math.trunc(num(a, 0)), num(a, 0) - Math.trunc(num(a, 0))],
      huge: Infinity,
      pi: Math.PI,
      random: (a) => {
        const r = (rand.next() % 2147483647) / 2147483647;
        if (a.length === 0) return [r];
        const lo = a.length === 1 ? 1 : int(a, 0);
        const hi = int(a, a.length === 1 ? 0 : 1);
        argCheck(lo <= hi, a.length === 1 ? 1 : 2, "interval is empty");
        return [Math.floor(r * (hi - lo + 1)) + lo];
      },
      randomseed: (a) => (rand.seed(int(a, 0)), []),
    }),
  );

  /* --------------------------------------------------------- cjson, bit */
  G.set("cjson", library({ encode: (a) => (argCheck(a.length === 1, 1, "expected 1 argument"), [encodeJson(a[0], fail)]), decode: (a) => (argCheck(a.length === 1, 1, "expected 1 argument"), [decodeJson(str(a, 0), fail)]), null: CJSON_NULL }));
  const i32 = (a: LuaValue[], i: number) => Number(BigInt.asIntN(32, BigInt(Math.round(num(a, i)))));
  const fold = (f: (x: number, y: number) => number) => (a: LuaValue[]) => [a.map((_, i) => i32(a, i)).reduce(f) | 0];
  G.set(
    "bit",
    library({
      tobit: (a) => [i32(a, 0)], bnot: (a) => [~i32(a, 0)], band: fold((x, y) => x & y), bor: fold((x, y) => x | y), bxor: fold((x, y) => x ^ y),
      lshift: (a) => [i32(a, 0) << (i32(a, 1) & 31)], rshift: (a) => [(i32(a, 0) >>> (i32(a, 1) & 31)) | 0], arshift: (a) => [i32(a, 0) >> (i32(a, 1) & 31)],
      tohex: (a) => [(i32(a, 0) >>> 0).toString(16).padStart(8, "0")],
    }),
  );

  G.missing = (k) => fail(NOT_HERE.includes(String(k)) ? `LAB '${String(k)}' exists in Redis but not in this interpreter` : `Script attempted to access nonexistent global variable '${String(k)}'`);
}

/** Stable made-up addresses for tostring({}). */
const addresses = new WeakMap<object, string>();
let nextAddress = 0x7f0000001000;
function addressOf(o: object): string {
  let a = addresses.get(o);
  if (!a) addresses.set(o, (a = (nextAddress += 64).toString(16)));
  return a;
}

function format(a: LuaValue[], fail: (m: string) => never): string {
  let n = 0;
  return str(a, 0).replace(/%(?:%|([-+ #0]*)(\d*)(?:\.(\d*))?([\s\S]?))/g, (whole, flags = "", width = "", prec: string | undefined, conv = "") => {
    if (whole === "%%") return "%";
    n++;
    if (!conv || !"cdiouxXeEfgGqs".includes(conv)) fail(`invalid option '%${conv}' to 'format'`);
    if (n >= a.length) wrong(a, n, "cdiouxXeEfgG".includes(conv) ? "number" : "string");
    const p = prec === undefined ? undefined : Number(prec || 0);
    const pad = (sign: string, body: string, zero = flags.includes("0")) => {
      const room = Number(width || 0) - sign.length - body.length;
      if (room <= 0) return sign + body;
      if (flags.includes("-")) return sign + body + " ".repeat(room);
      return zero ? sign + "0".repeat(room) + body : " ".repeat(room) + sign + body;
    };
    const signOf = (neg: boolean) => (neg ? "-" : flags.includes("+") ? "+" : flags.includes(" ") ? " " : "");
    if (conv === "q") return `"${str(a, n).replace(/["\\\n\r\0]/g, (c) => ({ '"': '\\"', "\\": "\\\\", "\n": "\\\n", "\r": "\\r", "\0": "\\000" })[c] as string)}"`;
    if (conv === "s") return pad("", p === undefined ? str(a, n) : str(a, n).slice(0, p), false);
    const v = num(a, n);
    if (conv === "c") return pad("", String.fromCharCode(Math.trunc(v) & 255), false);
    if ("di".includes(conv)) {
      const i = toI64(v);
      return pad(signOf(i < 0n), String(i < 0n ? -i : i).padStart(p ?? 0, "0"), flags.includes("0") && p === undefined);
    }
    if ("uoxX".includes(conv)) {
      const s = BigInt.asUintN(64, toI64(v)).toString(conv === "u" ? 10 : conv === "o" ? 8 : 16);
      const body = (conv === "X" ? s.toUpperCase() : s).padStart(p ?? 0, "0");
      return pad(flags.includes("#") && conv !== "u" && v !== 0 ? (conv === "o" ? "0" : `0${conv}`) : "", body);
    }
    const x = Math.abs(v);
    let body: string;
    if (!Number.isFinite(v)) body = Number.isNaN(v) ? "nan" : "inf";
    else if (conv === "f") body = x < 1e21 ? x.toFixed(p ?? 6) : BigInt(x).toString() + ((p ?? 6) ? `.${"0".repeat(p ?? 6)}` : "");
    else if (conv === "e" || conv === "E") body = x.toExponential(p ?? 6).replace(/e([+-])(\d)$/, "e$10$2");
    else body = fmtG(x, p === undefined ? 6 : p || 1);
    if ("EG".includes(conv)) body = body.toUpperCase();
    return pad(signOf(v < 0 || Object.is(v, -0) || Number.isNaN(v)), body, flags.includes("0") && Number.isFinite(v));
  });
}
