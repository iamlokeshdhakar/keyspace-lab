/** Lua 5.1 values, as the interpreter in this folder uses them. Strings are byte strings, as in the rest of the engine. */
export type LuaFn = { fn: (args: LuaValue[]) => LuaValue[]; lua: boolean };
/** cjson.null, the one userdata a script meets. */
export const CJSON_NULL = { userdata: true } as const;
export type LuaValue = undefined | boolean | number | string | LuaTable | LuaFn | typeof CJSON_NULL;

/** A raised Lua error. `line` is where it was raised, once known. */
export class LuaError extends Error {
  value: LuaValue;
  line = 0;
  constructor(value: LuaValue) {
    super(typeof value === "string" ? value : "error object");
    this.value = value;
  }
}
/** "bad argument" from a library function. The call site knows the name and adds it. */
export class ArgError extends Error {
  arg: number;
  constructor(arg: number, what: string) {
    super(what);
    this.arg = arg;
  }
}
/** The script used up its steps. Stands for a script that runs past busy-reply-threshold. */
export class StepLimit extends Error {}

export class LuaTable {
  /** Items 1 to n. A hole is undefined. */
  arr: LuaValue[] = [];
  hash = new Map<LuaValue, LuaValue>();
  readonly = false;
  /** What reading a missing key does, for tables that refuse it. */
  missing: ((k: LuaValue) => never) | null = null;

  static of(items: LuaValue[]): LuaTable {
    const t = new LuaTable();
    t.arr = items;
    return t;
  }
  get(k: LuaValue): LuaValue {
    const v = typeof k === "number" && k >= 1 && k <= this.arr.length && Number.isInteger(k) ? this.arr[k - 1] : this.hash.get(k);
    if (v === undefined && this.missing) this.missing(k);
    return v;
  }
  set(k: LuaValue, v: LuaValue): void {
    if (this.readonly) throw new LuaError("Attempt to modify a readonly table");
    if (typeof k === "number" && Number.isInteger(k)) {
      if (k >= 1 && k <= this.arr.length) {
        this.arr[k - 1] = v;
        return;
      }
      if (k === this.arr.length + 1 && v !== undefined) {
        this.arr.push(v);
        this.hash.delete(k);
        for (let n = k + 1; this.hash.has(n); n++) {
          this.arr.push(this.hash.get(n));
          this.hash.delete(n);
        }
        return;
      }
    }
    if (v === undefined) this.hash.delete(k);
    else this.hash.set(k, v);
  }
  /** The # operator: a border, found by halving when the last item is nil (luaH_getn). */
  length(): number {
    let j = this.arr.length;
    if (j === 0 || this.arr[j - 1] !== undefined) return j;
    let i = 0;
    while (j - i > 1) {
      const m = (i + j) >> 1;
      if (this.arr[m - 1] === undefined) j = m;
      else i = m;
    }
    return i;
  }
  /** Keys with a value: 1 to n first, then the rest in the order they were added. Redis walks real buckets here. */
  keys(): LuaValue[] {
    const out: LuaValue[] = [];
    this.arr.forEach((v, i) => v !== undefined && out.push(i + 1));
    for (const k of this.hash.keys()) out.push(k);
    return out;
  }
}

export function typeOf(v: LuaValue): string {
  if (v === undefined) return "nil";
  if (v instanceof LuaTable) return "table";
  if (typeof v === "object") return "fn" in v ? "function" : "userdata";
  return typeof v;
}
export const truthy = (v: LuaValue) => v !== undefined && v !== false;

/** C's %.<p>g */
export function fmtG(n: number, p: number): string {
  if (Number.isNaN(n)) return "-nan"; // what 0/0 prints on x86-64
  if (!Number.isFinite(n)) return n > 0 ? "inf" : "-inf";
  if (n === 0) return Object.is(n, -0) ? "-0" : "0";
  const digits = Math.max(1, p);
  const [mant, e] = n.toExponential(digits - 1).split("e");
  const x = Number(e);
  const strip = (s: string) => (s.includes(".") ? s.replace(/\.?0+$/, "") : s);
  if (x < -4 || x >= digits) return `${strip(mant)}e${x < 0 ? "-" : "+"}${String(Math.abs(x)).padStart(2, "0")}`;
  return strip(n.toFixed(digits - 1 - x));
}
/** tostring() on a number: LUAI_NUMFFORMAT is %.14g. */
export const numStr = (n: number) => fmtG(n, 14);

/** luaO_str2d: what counts as a number in a string. */
export function strNum(s: string): number | undefined {
  const t = s.replace(/^[ \t\n\v\f\r]+|[ \t\n\v\f\r]+$/g, "");
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return Number(t);
  const hex = /^([+-]?)0x([0-9a-f]+)$/i.exec(t);
  if (hex) return (hex[1] === "-" ? -1 : 1) * parseInt(hex[2], 16);
  const inf = /^([+-]?)(inf|infinity|nan)$/i.exec(t);
  if (inf) return inf[2].toLowerCase() === "nan" ? NaN : inf[1] === "-" ? -Infinity : Infinity;
  return undefined;
}
export const toNum = (v: LuaValue): number | undefined => (typeof v === "number" ? v : typeof v === "string" ? strNum(v) : undefined);
export const toStr = (v: LuaValue): string | undefined => (typeof v === "string" ? v : typeof v === "number" ? numStr(v) : undefined);

/** A C cast from double to long long on x86-64: truncates, and anything out of range becomes the smallest value. */
export function toI64(n: number): bigint {
  if (!(n >= -9223372036854775808 && n < 9223372036854775808)) return -9223372036854775808n;
  return BigInt(Math.trunc(n));
}
