import { parse, type Expr, type FnBody, type Stat } from "./parse";
import { ArgError, LuaError, LuaTable, StepLimit, toNum, toStr, truthy, typeOf, type LuaFn, type LuaValue } from "./values";

/** One local variable. Each `local` opens a new one, so closures keep the variable they saw. */
interface Env {
  name: string;
  v: LuaValue;
  up: Env | null;
}
interface Frame {
  varargs: LuaValue[];
}
class Break {}
class Return {
  values: LuaValue[];
  constructor(values: LuaValue[]) {
    this.values = values;
  }
}
const BREAK = new Break();
/** Real Lua allows about 20,000 nested calls. A browser's own stack is smaller. */
const MAX_DEPTH = 180;

export class Interp {
  globals = new LuaTable();
  steps = 0;
  maxSteps: number;
  chunk: string;
  /** The line being run in each active Lua function, innermost last. */
  lines: number[] = [0];
  /** The string library, which is what ("x"):upper() looks in. */
  strings: LuaTable = new LuaTable();

  constructor(maxSteps = 200_000, chunk = "user_script") {
    this.maxSteps = maxSteps;
    this.chunk = chunk;
  }

  get line(): number {
    return this.lines[this.lines.length - 1];
  }
  /** luaL_where: the position in front of a message. Level 1 is the function that is running. */
  where(level = 1): string {
    const l = this.lines[this.lines.length - level];
    return l ? `${this.chunk}:${l}: ` : "";
  }
  error(msg: string): never {
    throw this.raise(new LuaError(this.where() + msg));
  }
  raise(e: LuaError): LuaError {
    if (!e.line) e.line = this.line;
    return e;
  }

  /** Runs a chunk and returns what it returns. */
  run(source: string): LuaValue[] {
    return this.function(parse(source, this.chunk), null).fn([]);
  }

  function(def: FnBody, up: Env | null): LuaFn {
    return {
      lua: true,
      fn: (args) => {
        if (this.lines.length > MAX_DEPTH) this.error("stack overflow");
        let env = up;
        def.params.forEach((name, i) => (env = { name, v: args[i], up: env }));
        this.lines.push(this.line);
        try {
          const r = this.block(def.body, env, { varargs: def.vararg ? args.slice(def.params.length) : [] });
          return r instanceof Return ? r.values : [];
        } catch (e) {
          if (e instanceof LuaError) this.raise(e);
          throw e;
        } finally {
          this.lines.pop();
        }
      },
    };
  }

  private tick(line: number): void {
    this.lines[this.lines.length - 1] = line;
    if (++this.steps > this.maxSteps) throw new StepLimit();
  }

  private block(body: Stat[], env: Env | null, f: Frame): Break | Return | null {
    for (const s of body) {
      this.tick(s.line);
      switch (s.k) {
        case "local": {
          const vs = this.list(s.exprs, env, f, s.names.length);
          s.names.forEach((name, i) => (env = { name, v: vs[i], up: env }));
          break;
        }
        case "localfn": {
          const cell: Env = { name: s.name, v: undefined, up: env };
          env = cell;
          cell.v = this.eval(s.fn, env, f);
          break;
        }
        case "assign": {
          const places = s.targets.map((t) => (t.k === "index" ? { t, obj: this.eval(t.obj, env, f), key: this.eval(t.key, env, f) } : { t, obj: undefined, key: undefined }));
          const vs = this.list(s.exprs, env, f, s.targets.length);
          places.forEach(({ t, obj, key }, i) => {
            if (t.k === "name") this.assign(t.name, t.scope, vs[i], env);
            else if (t.k === "index") {
              this.lines[this.lines.length - 1] = t.line;
              if (!(obj instanceof LuaTable)) this.typeError("index", obj, t.obj);
              if (key === undefined) this.error("table index is nil");
              if (typeof key === "number" && Number.isNaN(key)) this.error("table index is NaN");
              this.tableSet(obj as LuaTable, key, vs[i]);
            }
          });
          break;
        }
        case "expr":
          this.multi(s.e, env, f);
          break;
        case "do": {
          const r = this.block(s.body, env, f);
          if (r) return r;
          break;
        }
        case "while":
          while (truthy(this.eval(s.cond, env, f))) {
            this.tick(s.line);
            const r = this.block(s.body, env, f);
            if (r instanceof Return) return r;
            if (r) break;
          }
          break;
        case "repeat":
          for (;;) {
            this.tick(s.line);
            const inner: { env: Env | null } = { env };
            const r = this.repeatBody(s.body, inner, f);
            if (r instanceof Return) return r;
            if (r || truthy(this.eval(s.cond, inner.env, f))) break;
          }
          break;
        case "if": {
          const arm = s.arms.find((a) => a.cond === null || truthy(this.eval(a.cond, env, f)));
          const r = arm ? this.block(arm.body, env, f) : null;
          if (r) return r;
          break;
        }
        case "for": {
          const [from, to, step] = [s.from, s.to, s.step].map((e, i) => {
            const v = e ? toNum(this.eval(e, env, f)) : 1;
            return v ?? this.error(`'for' ${["initial value", "limit", "step"][i]} must be a number`);
          });
          for (let i = from; step > 0 ? i <= to : i >= to; i += step) {
            this.tick(s.line);
            const r = this.block(s.body, { name: s.name, v: i, up: env }, f);
            if (r instanceof Return) return r;
            if (r) break;
          }
          break;
        }
        case "forin": {
          const [iter, state, init] = this.list(s.exprs, env, f, 3);
          let control = init;
          for (;;) {
            this.tick(s.line);
            if (typeOf(iter) !== "function") this.error(`attempt to call a ${typeOf(iter)} value`);
            const vs = (iter as LuaFn).fn([state, control]);
            if (vs[0] === undefined) break;
            control = vs[0];
            let inner = env;
            s.names.forEach((name, i) => (inner = { name, v: vs[i], up: inner }));
            const r = this.block(s.body, inner, f);
            if (r instanceof Return) return r;
            if (r) break;
          }
          break;
        }
        case "return":
          return new Return(this.list(s.exprs, env, f));
        case "break":
          return BREAK;
      }
    }
    return null;
  }

  /** Runs a repeat body so that its condition can see the body's locals. */
  private repeatBody(body: Stat[], scope: { env: Env | null }, f: Frame): Break | Return | null {
    for (const s of body) {
      if (s.k === "local") {
        this.tick(s.line);
        const vs = this.list(s.exprs, scope.env, f, s.names.length);
        s.names.forEach((name, i) => (scope.env = { name, v: vs[i], up: scope.env }));
        continue;
      }
      const r = this.block([s], scope.env, f);
      if (r) return r;
    }
    return null;
  }

  private cell(name: string, env: Env | null): Env {
    let e = env;
    while (e && e.name !== name) e = e.up;
    if (!e) throw new Error(`no such local: ${name}`);
    return e;
  }
  private assign(name: string, scope: string, v: LuaValue, env: Env | null): void {
    if (scope === "global") this.tableSet(this.globals, name, v);
    else this.cell(name, env).v = v;
  }
  private tableSet(t: LuaTable, k: LuaValue, v: LuaValue): void {
    if (t.readonly) this.error("Attempt to modify a readonly table");
    t.set(k, v);
  }

  /** Evaluates a list. The last expression may give many values or none. */
  private list(es: Expr[], env: Env | null, f: Frame, want?: number): LuaValue[] {
    const out: LuaValue[] = [];
    es.forEach((e, i) => (i === es.length - 1 ? out.push(...this.multi(e, env, f)) : out.push(this.eval(e, env, f))));
    if (want !== undefined) while (out.length < want) out.push(undefined);
    return out;
  }
  private multi(e: Expr, env: Env | null, f: Frame): LuaValue[] {
    if (e.k === "...") return f.varargs;
    if (e.k === "call") {
      const fn = this.eval(e.fn, env, f);
      return this.call(fn, this.list(e.args, env, f), e.fn, e.line, false);
    }
    if (e.k === "method") {
      const obj = this.eval(e.obj, env, f);
      const fn = this.index(obj, e.name, e.obj);
      const args = this.list(e.args, env, f);
      return this.call(fn, [obj, ...args], e, e.line, true);
    }
    return [this.eval(e, env, f)];
  }

  private call(fn: LuaValue, args: LuaValue[], site: Expr, line: number, method: boolean): LuaValue[] {
    this.tick(line);
    if (typeOf(fn) !== "function") {
      if (site.k === "method") this.error(`attempt to call method '${site.name}' (a ${typeOf(fn)} value)`);
      this.typeError("call", fn, site);
    }
    try {
      return (fn as LuaFn).fn(args);
    } catch (e) {
      if (e instanceof ArgError) {
        const name = site.k === "method" ? site.name : site.k === "name" ? site.name : site.k === "index" && site.key.k === "str" ? site.key.v : "?";
        const n = e.arg - (method ? 1 : 0);
        this.error(n === 0 ? `calling '${name}' on bad self (${e.message})` : `bad argument #${n} to '${name}' (${e.message})`);
      }
      if (e instanceof LuaError) this.raise(e);
      throw e;
    }
  }

  /** luaG_typeerror: names the variable when it can. */
  private typeError(what: string, v: LuaValue, e: Expr): never {
    let who = "";
    if (e.k === "name") who = `${e.scope} '${e.name}' `;
    else if (e.k === "index") who = `field '${e.key.k === "str" ? e.key.v : "?"}' `;
    else if (e.k === "method") who = "";
    return this.error(who ? `attempt to ${what} ${who}(a ${typeOf(v)} value)` : `attempt to ${what} a ${typeOf(v)} value`);
  }

  private index(obj: LuaValue, key: LuaValue, site: Expr): LuaValue {
    if (obj instanceof LuaTable) return obj.get(key);
    if (typeof obj === "string") return this.strings.get(key);
    return this.typeError("index", obj, site);
  }

  private eval(e: Expr, env: Env | null, f: Frame): LuaValue {
    switch (e.k) {
      case "nil":
        return undefined;
      case "true":
        return true;
      case "false":
        return false;
      case "num":
      case "str":
        return e.v;
      case "name":
        if (e.scope !== "global") return this.cell(e.name, env).v;
        this.lines[this.lines.length - 1] = e.line;
        return this.globals.get(e.name);
      case "paren":
        return this.eval(e.a, env, f);
      case "...":
      case "call":
      case "method":
        return this.multi(e, env, f)[0];
      case "index": {
        const obj = this.eval(e.obj, env, f);
        const key = this.eval(e.key, env, f);
        this.lines[this.lines.length - 1] = e.line;
        return this.index(obj, key, e.obj);
      }
      case "fn":
        return this.function(e.body, env);
      case "table": {
        const t = new LuaTable();
        const items: LuaValue[] = [];
        e.items.forEach((it, i) => {
          if (it.key) {
            const k = this.eval(it.key, env, f);
            if (k === undefined) this.error("table index is nil");
            t.set(k, this.eval(it.v, env, f));
          } else if (i === e.items.length - 1) items.push(...this.multi(it.v, env, f));
          else items.push(this.eval(it.v, env, f));
        });
        // Positional items win over [1] = x written earlier.
        if (items.length) {
          for (let i = 1; i <= items.length; i++) t.hash.delete(i);
          t.arr = items;
        }
        return t;
      }
      case "un": {
        const v = this.eval(e.a, env, f);
        this.lines[this.lines.length - 1] = e.line;
        if (e.op === "not") return !truthy(v);
        if (e.op === "#") return typeof v === "string" ? v.length : v instanceof LuaTable ? v.length() : this.typeError("get length of", v, e.a);
        const n = toNum(v);
        return n === undefined ? this.typeError("perform arithmetic on", v, e.a) : -n;
      }
      case "bin":
        return this.binary(e, env, f);
    }
  }

  private binary(e: Extract<Expr, { k: "bin" }>, env: Env | null, f: Frame): LuaValue {
    const a = this.eval(e.a, env, f);
    if (e.op === "and") return truthy(a) ? this.eval(e.b, env, f) : a;
    if (e.op === "or") return truthy(a) ? a : this.eval(e.b, env, f);
    const b = this.eval(e.b, env, f);
    this.lines[this.lines.length - 1] = e.line;
    switch (e.op) {
      case "==":
        return a === b;
      case "~=":
        return a !== b;
      case "<":
        return this.less(a, b);
      case ">":
        return this.less(b, a);
      case "<=":
        return this.less(a, b, true);
      case ">=":
        return this.less(b, a, true);
      case "..": {
        const x = toStr(a);
        const y = toStr(b);
        // The right side is looked at first only if the left one is fine (luaG_concaterror).
        if (x === undefined || y === undefined) return x === undefined ? this.typeError("concatenate", a, e.a) : this.typeError("concatenate", b, e.b);
        return x + y;
      }
    }
    const x = toNum(a);
    const y = toNum(b);
    if (x === undefined || y === undefined) return x === undefined ? this.typeError("perform arithmetic on", a, e.a) : this.typeError("perform arithmetic on", b, e.b);
    switch (e.op) {
      case "+":
        return x + y;
      case "-":
        return x - y;
      case "*":
        return x * y;
      case "/":
        return x / y;
      case "%":
        return x - Math.floor(x / y) * y;
      default:
        return x ** y;
    }
  }

  less(a: LuaValue, b: LuaValue, orEqual = false, where = this.where()): boolean {
    if (typeof a === "number" && typeof b === "number") return orEqual ? a <= b : a < b;
    if (typeof a === "string" && typeof b === "string") return orEqual ? a <= b : a < b;
    const [x, y] = [typeOf(a), typeOf(b)];
    throw this.raise(new LuaError(`${where}attempt to compare ${x === y ? `two ${x} values` : `${x} with ${y}`}`));
  }
}
