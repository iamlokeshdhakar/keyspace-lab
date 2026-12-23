import { strNum } from "./values";

/** Lexer and parser for Lua 5.1, with the messages of the real one. Nothing is left out of the grammar. */
export type Expr =
  | { k: "nil" | "true" | "false" | "..."; line: number }
  | { k: "num"; v: number; line: number }
  | { k: "str"; v: string; line: number }
  | { k: "name"; name: string; scope: "local" | "upvalue" | "global"; line: number }
  | { k: "index"; obj: Expr; key: Expr; line: number }
  | { k: "call"; fn: Expr; args: Expr[]; line: number }
  | { k: "method"; obj: Expr; name: string; args: Expr[]; line: number }
  | { k: "fn"; body: FnBody; line: number }
  | { k: "bin"; op: string; a: Expr; b: Expr; line: number }
  | { k: "un"; op: string; a: Expr; line: number }
  | { k: "paren"; a: Expr; line: number }
  | { k: "table"; items: { key: Expr | null; v: Expr }[]; line: number };
export interface FnBody {
  params: string[];
  vararg: boolean;
  body: Stat[];
}
export type Stat =
  | { k: "local"; names: string[]; exprs: Expr[]; line: number }
  | { k: "localfn"; name: string; fn: Expr; line: number }
  | { k: "assign"; targets: Expr[]; exprs: Expr[]; line: number }
  | { k: "expr"; e: Expr; line: number }
  | { k: "do"; body: Stat[]; line: number }
  | { k: "while"; cond: Expr; body: Stat[]; line: number }
  | { k: "repeat"; cond: Expr; body: Stat[]; line: number }
  | { k: "if"; arms: { cond: Expr | null; body: Stat[] }[]; line: number }
  | { k: "for"; name: string; from: Expr; to: Expr; step: Expr | null; body: Stat[]; line: number }
  | { k: "forin"; names: string[]; exprs: Expr[]; body: Stat[]; line: number }
  | { k: "return"; exprs: Expr[]; line: number }
  | { k: "break"; line: number };

type Tok = { t: "name" | "num" | "str" | "op" | "eof"; v: string; raw: string; n: number; line: number };
export class CompileError extends Error {}

const WORDS = new Set("and break do else elseif end false for function if in local nil not or repeat return then true until while".split(" "));
const OPS = ["...", "..", "==", "~=", "<=", ">=", ..."+-*/%^#<>=(){}[];:,."];
const PRIORITY: Record<string, [number, number]> = {
  or: [1, 1], and: [2, 2], "<": [3, 3], ">": [3, 3], "<=": [3, 3], ">=": [3, 3], "~=": [3, 3], "==": [3, 3],
  "..": [5, 4], "+": [6, 6], "-": [6, 6], "*": [7, 7], "/": [7, 7], "%": [7, 7], "^": [10, 9],
};
const UNARY = 8;

function lex(src: string, fail: (line: number, msg: string, near: string) => never): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  let line = 1;
  const push = (t: Tok["t"], v: string, raw: string, n = 0) => out.push({ t, v, raw, n, line });
  /** [[ ... ]] and [==[ ... ]==]. Returns null if this isn't one. */
  const long = (what: string): string | null => {
    const open = /^\[(=*)\[/.exec(src.slice(i, i + 40));
    if (!open) return null;
    const end = src.indexOf(`]${open[1]}]`, i + open[0].length);
    if (end === -1) {
      line += src.slice(i).split("\n").length - 1;
      return fail(line, `unfinished long ${what}`, "<eof>");
    }
    const text = src.slice(i + open[0].length, end);
    line += text.split("\n").length - 1;
    i = end + open[0].length;
    return text.replace(/^\r?\n/, "");
  };
  while (i < src.length) {
    const c = src[i];
    if (c === "\n") line++;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (src.startsWith("--", i)) {
      i += 2;
      if (src[i] === "[" && long("comment") !== null) continue;
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    const word = /^[A-Za-z_]\w*/.exec(src.slice(i, i + 256));
    if (word) {
      push(WORDS.has(word[0]) ? "op" : "name", word[0], word[0]);
      i += word[0].length;
      continue;
    }
    if (/\d/.test(c) || (c === "." && /\d/.test(src[i + 1] ?? ""))) {
      const raw = (/^(?:[\d.]+(?:[eE][+-]?)?)(?:\w|\.)*/.exec(src.slice(i)) as RegExpExecArray)[0];
      const n = strNum(raw);
      if (n === undefined) fail(line, "malformed number", raw);
      push("num", raw, raw, n);
      i += raw.length;
      continue;
    }
    if (c === '"' || c === "'") {
      const from = i++;
      let s = "";
      while (src[i] !== c) {
        if (i >= src.length) fail(line, "unfinished string", "<eof>");
        if (src[i] === "\n") fail(line, "unfinished string", src.slice(from, i));
        if (src[i] !== "\\") {
          s += src[i++];
          continue;
        }
        const e = src[++i];
        const num = /^\d{1,3}/.exec(src.slice(i, i + 3));
        if (num) {
          if (Number(num[0]) > 255) fail(line, "escape sequence too large", src.slice(from, i + num[0].length));
          s += String.fromCharCode(Number(num[0]));
          i += num[0].length;
        } else if (e !== undefined) {
          if (e === "\n") line++;
          s += ({ n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", f: "\f", v: "\v" } as Record<string, string>)[e] ?? e;
          i++;
        }
      }
      i++;
      push("str", s, src.slice(from, i));
      continue;
    }
    if (c === "[") {
      const from = i;
      const text = long("string");
      if (text !== null) {
        push("str", text, src.slice(from, i));
        continue;
      }
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) return fail(line, "unexpected symbol", c);
    push("op", op, op);
    i += op.length;
  }
  push("eof", "<eof>", "<eof>");
  return out;
}

/** Compiles a chunk. Throws CompileError with the text Redis puts after "Error compiling script". */
export function parse(source: string, chunk = "user_script"): FnBody {
  const fail = (line: number, msg: string, near?: string): never => {
    throw new CompileError(`${chunk}:${line}: ${msg}${near === undefined ? "" : ` near '${near}'`}`);
  };
  const toks = lex(source, fail);
  let p = 0;
  /** Each function has its own list of blocks, and each block its own names. */
  type Fn = { blocks: string[][]; vararg: boolean; loops: number };
  const fns: Fn[] = [{ blocks: [[]], vararg: true, loops: 0 }];
  const fn = () => fns[fns.length - 1];
  const declare = (n: string) => fn().blocks[fn().blocks.length - 1].push(n);
  const scopeOf = (n: string): "local" | "upvalue" | "global" => {
    if (fn().blocks.some((b) => b.includes(n))) return "local";
    return fns.slice(0, -1).some((f) => f.blocks.some((b) => b.includes(n))) ? "upvalue" : "global";
  };
  const cur = () => toks[p];
  const is = (v: string) => cur().t === "op" && cur().v === v;
  const accept = (v: string) => (is(v) ? (p++, true) : false);
  const bad = (msg: string): never => fail(cur().line, msg, cur().raw);
  const expect = (v: string) => (accept(v) ? undefined : bad(`'${v}' expected`));
  const close = (v: string, open: string, line: number) => {
    if (accept(v)) return;
    if (line === cur().line) bad(`'${v}' expected`);
    bad(`'${v}' expected (to close '${open}' at line ${line})`);
  };
  const name = (): string => {
    if (cur().t !== "name") bad("'<name>' expected");
    return toks[p++].v;
  };

  const block = (declared: string[] = [], loop = false): Stat[] => {
    fn().blocks.push([...declared]);
    if (loop) fn().loops++;
    const out = statements();
    if (loop) fn().loops--;
    fn().blocks.pop();
    return out;
  };
  const ends = () => cur().t === "eof" || ["end", "else", "elseif", "until"].some(is);
  function statements(): Stat[] {
    const out: Stat[] = [];
    while (!ends()) {
      const s = statement();
      out.push(s);
      accept(";");
      if (s.k === "return" || s.k === "break") break;
    }
    return out;
  }
  function body(line: number, method: boolean): FnBody {
    expect("(");
    const params: string[] = method ? ["self"] : [];
    let vararg = false;
    if (!is(")"))
      do {
        if (accept("...")) {
          vararg = true;
          break;
        }
        params.push(name());
      } while (accept(","));
    expect(")");
    fns.push({ blocks: [[...params]], vararg, loops: 0 });
    const b = statements();
    fns.pop();
    close("end", "function", line);
    return { params, vararg, body: b };
  }
  function statement(): Stat {
    const line = cur().line;
    if (accept("if")) {
      const arms: { cond: Expr | null; body: Stat[] }[] = [];
      do {
        const cond = expr();
        expect("then");
        arms.push({ cond, body: block() });
      } while (accept("elseif"));
      if (accept("else")) arms.push({ cond: null, body: block() });
      close("end", "if", line);
      return { k: "if", arms, line };
    }
    if (accept("while")) {
      const cond = expr();
      expect("do");
      const b = block([], true);
      close("end", "while", line);
      return { k: "while", cond, body: b, line };
    }
    if (accept("do")) {
      const b = block();
      close("end", "do", line);
      return { k: "do", body: b, line };
    }
    if (accept("for")) {
      const first = name();
      if (accept("=")) {
        const from = expr();
        expect(",");
        const to = expr();
        const step = accept(",") ? expr() : null;
        expect("do");
        const b = block([first], true);
        close("end", "for", line);
        return { k: "for", name: first, from, to, step, body: b, line };
      }
      const names = [first];
      while (accept(",")) names.push(name());
      if (!accept("in")) bad("'=' or 'in' expected");
      const exprs = list();
      expect("do");
      const b = block(names, true);
      close("end", "for", line);
      return { k: "forin", names, exprs, body: b, line };
    }
    if (accept("repeat")) {
      // The condition can see the locals of the body.
      fn().blocks.push([]);
      fn().loops++;
      const b = statements();
      fn().loops--;
      close("until", "repeat", line);
      const cond = expr();
      fn().blocks.pop();
      return { k: "repeat", cond, body: b, line };
    }
    if (accept("function")) {
      let target: Expr = nameExpr(name(), line);
      let method = false;
      while (is(".") || is(":")) {
        method = toks[p++].v === ":";
        target = { k: "index", obj: target, key: { k: "str", v: name(), line }, line };
        if (method) break;
      }
      return { k: "assign", targets: [target], exprs: [{ k: "fn", body: body(line, method), line }], line };
    }
    if (accept("local")) {
      if (accept("function")) {
        const n = name();
        declare(n);
        return { k: "localfn", name: n, fn: { k: "fn", body: body(line, false), line }, line };
      }
      const names = [name()];
      while (accept(",")) names.push(name());
      const exprs = accept("=") ? list() : [];
      names.forEach(declare);
      return { k: "local", names, exprs, line };
    }
    if (accept("return")) return { k: "return", exprs: ends() || is(";") ? [] : list(), line };
    if (accept("break")) {
      if (!fn().loops) bad("no loop to break");
      return { k: "break", line };
    }
    const e = suffixed();
    if (e.k === "call" || e.k === "method") return { k: "expr", e, line };
    const targets: Expr[] = [e];
    const check = (x: Expr): void => {
      if (x.k !== "name" && x.k !== "index") bad("syntax error");
    };
    check(e);
    while (accept(",")) {
      const t = suffixed();
      check(t);
      targets.push(t);
    }
    expect("=");
    return { k: "assign", targets, exprs: list(), line };
  }
  const nameExpr = (n: string, line: number): Expr => ({ k: "name", name: n, scope: scopeOf(n), line });
  function list(): Expr[] {
    const out = [expr()];
    while (accept(",")) out.push(expr());
    return out;
  }
  function primary(): Expr {
    const line = cur().line;
    if (cur().t === "name") return nameExpr(name(), line);
    if (accept("(")) {
      const a = expr();
      close(")", "(", line);
      return { k: "paren", a, line };
    }
    return bad("unexpected symbol");
  }
  function suffixed(): Expr {
    let e = primary();
    for (;;) {
      const line = cur().line;
      if (accept(".")) e = { k: "index", obj: e, key: { k: "str", v: name(), line }, line };
      else if (accept("[")) {
        const key = expr();
        expect("]");
        e = { k: "index", obj: e, key, line };
      } else if (accept(":")) {
        const n = name();
        e = { k: "method", obj: e, name: n, args: args(), line };
      } else if (is("(") || is("{") || cur().t === "str") e = { k: "call", fn: e, args: args(), line };
      else return e;
    }
  }
  function args(): Expr[] {
    const { t, v, line } = cur();
    if (t === "str") {
      p++;
      return [{ k: "str", v, line }];
    }
    if (is("{")) return [table()];
    if (!is("(")) bad("function arguments expected");
    if (p > 0 && toks[p - 1].line !== line) bad("ambiguous syntax (function call x new statement)");
    p++;
    if (accept(")")) return [];
    const out = list();
    close(")", "(", line);
    return out;
  }
  function table(): Expr {
    const line = cur().line;
    expect("{");
    const items: { key: Expr | null; v: Expr }[] = [];
    while (!is("}")) {
      if (accept("[")) {
        const key = expr();
        expect("]");
        expect("=");
        items.push({ key, v: expr() });
      } else if (cur().t === "name" && toks[p + 1].t === "op" && toks[p + 1].v === "=") {
        const key: Expr = { k: "str", v: name(), line };
        p++;
        items.push({ key, v: expr() });
      } else items.push({ key: null, v: expr() });
      if (!accept(",") && !accept(";")) break;
    }
    close("}", "{", line);
    return { k: "table", items, line };
  }
  function simple(): Expr {
    const { t, v, n, line } = cur();
    if (t === "num") return p++, { k: "num", v: n, line };
    if (t === "str") return p++, { k: "str", v, line };
    for (const w of ["nil", "true", "false"] as const) if (accept(w)) return { k: w, line };
    if (is("...")) {
      if (!fn().vararg) bad("cannot use '...' outside a vararg function");
      p++;
      return { k: "...", line };
    }
    if (is("{")) return table();
    if (accept("function")) return { k: "fn", body: body(line, false), line };
    return suffixed();
  }
  function expr(limit = 0): Expr {
    const start = cur();
    let a: Expr;
    const un = ["not", "-", "#"].find((o) => is(o));
    if (un) {
      p++;
      const v = expr(UNARY);
      // Constants are folded, so -0 stays -0.
      a = un === "-" && v.k === "num" ? { k: "num", v: -v.v, line: v.line } : { k: "un", op: un, a: v, line: start.line };
    } else a = simple();
    for (;;) {
      const op = cur();
      const pr = op.t === "op" ? PRIORITY[op.v] : undefined;
      if (!pr || pr[0] <= limit) return a;
      p++;
      a = { k: "bin", op: op.v, a, b: expr(pr[1]), line: op.line };
    }
  }

  const out = statements();
  if (cur().t !== "eof") bad("'<eof>' expected");
  return { params: [], vararg: true, body: out };
}
