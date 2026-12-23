import { toBytes } from "../util";
import { CJSON_NULL, LuaTable, numStr, typeOf, type LuaValue } from "./values";

/** cjson.encode and cjson.decode with the settings Redis ships (lua_cjson.c). */
export function encodeJson(v: LuaValue, fail: (m: string) => never): string {
  const go = (x: LuaValue, depth: number): string => {
    if (depth > 1000) fail(`Cannot serialise, excessive depth (${depth})`);
    if (x === undefined || x === CJSON_NULL) return "null";
    if (typeof x === "boolean") return String(x);
    if (typeof x === "string") return quote(x);
    if (typeof x === "number") {
      if (!Number.isFinite(x)) fail("Cannot serialise number: must not be NaN or Inf");
      return numStr(x);
    }
    if (!(x instanceof LuaTable)) return fail(`Cannot serialise ${typeOf(x)}: type not supported`);
    const keys = x.keys();
    // An array has only whole keys from 1. An empty table is an object.
    if (keys.length && keys.every((k) => typeof k === "number" && k >= 1 && Number.isInteger(k))) {
      const max = Math.max(...(keys as number[]));
      if (max > 10 && max > keys.length * 2) fail("Cannot serialise table: excessively sparse array");
      return `[${Array.from({ length: max }, (_, i) => go(x.get(i + 1), depth + 1)).join(",")}]`;
    }
    return `{${keys
      .map((k) => {
        if (typeof k !== "string" && typeof k !== "number") return fail("Cannot serialise table: table key must be a number or string");
        return `${typeof k === "number" ? `"${numStr(k)}"` : quote(k)}:${go(x.get(k), depth + 1)}`;
      })
      .join(",")}}`;
  };
  return go(v, 1);
}
const ESC: Record<string, string> = { '"': '\\"', "\\": "\\\\", "/": "\\/", "\b": "\\b", "\f": "\\f", "\n": "\\n", "\r": "\\r", "\t": "\\t" };
const quote = (s: string) => `"${s.replace(/["\\/\x00-\x1f\x7f]/g, (c) => ESC[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)}"`;

export function decodeJson(s: string, fail: (m: string) => never): LuaValue {
  let i = 0;
  type Tok = { t: string; v?: LuaValue; at: number };
  const next = (): Tok => {
    while (/[ \t\n\r]/.test(s[i] ?? "")) i++;
    const at = i;
    if (i >= s.length) return { t: "T_END", at };
    const c = s[i];
    const mark = { "{": "T_OBJ_BEGIN", "}": "T_OBJ_END", "[": "T_ARR_BEGIN", "]": "T_ARR_END", ":": "T_COLON", ",": "T_COMMA" }[c];
    if (mark) return i++, { t: mark, at };
    if (c === '"') {
      let out = "";
      for (i++; s[i] !== '"'; i++) {
        if (i >= s.length) return { t: "T_END", at: i };
        if (s[i] !== "\\") {
          out += s[i];
          continue;
        }
        const e = s[++i];
        const hex = /^u([0-9a-fA-F]{4})(?:\\u([dD][c-fC-F][0-9a-fA-F]{2}))?/.exec(s.slice(i, i + 11));
        const simple = ({ '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" } as Record<string, string>)[e];
        if (simple !== undefined) out += simple;
        else if (e === "u" && hex) {
          const hi = parseInt(hex[1], 16);
          const pair = hi >= 0xd800 && hi < 0xdc00 && hex[2];
          if (hi >= 0xd800 && hi < 0xe000 && !pair) return { t: "invalid unicode escape code", at: i - 1 };
          out += toBytes(pair ? String.fromCharCode(hi, parseInt(hex[2], 16)) : String.fromCharCode(hi));
          i += pair ? 10 : 4;
        } else return { t: e === "u" ? "invalid unicode escape code" : "invalid escape code", at: i - 1 };
      }
      i++;
      return { t: "T_STRING", v: out, at };
    }
    const num = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(s.slice(i));
    if (num) return (i += num[0].length), { t: "T_NUMBER", v: Number(num[0]), at };
    for (const [w, t, v] of [["true", "T_BOOLEAN", true], ["false", "T_BOOLEAN", false], ["null", "T_NULL", CJSON_NULL]] as const) if (s.startsWith(w, i)) return (i += w.length), { t, v, at };
    return { t: "invalid token", at };
  };
  const expected = (what: string, k: Tok): never => fail(`Expected ${what} but found ${k.t} at character ${k.at + 1}`);
  const value = (k: Tok, depth: number): LuaValue => {
    if (depth > 1000) fail(`Found too many nested data structures (${depth})`);
    if ("v" in k) return k.v;
    const t = new LuaTable();
    if (k.t === "T_ARR_BEGIN") {
      let x = next();
      if (x.t === "T_ARR_END") return t;
      for (;;) {
        t.arr.push(value(x, depth + 1));
        x = next();
        if (x.t === "T_ARR_END") return t;
        if (x.t !== "T_COMMA") expected("comma or array end", x);
        x = next();
      }
    }
    if (k.t === "T_OBJ_BEGIN") {
      let x = next();
      if (x.t === "T_OBJ_END") return t;
      for (;;) {
        if (x.t !== "T_STRING") expected("object key string", x);
        const key = x.v;
        x = next();
        if (x.t !== "T_COLON") expected("colon", x);
        t.set(key, value(next(), depth + 1));
        x = next();
        if (x.t === "T_OBJ_END") return t;
        if (x.t !== "T_COMMA") expected("comma or object end", x);
        x = next();
      }
    }
    return expected("value", k);
  };
  const v = value(next(), 1);
  const end = next();
  if (end.t !== "T_END") expected("the end", end);
  return v;
}
