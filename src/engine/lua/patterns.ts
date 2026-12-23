import { ArgError, LuaError } from "./values";

/** Lua patterns, after match() in lstrlib.c. Positions are 0-based here. */
const MAX_CAPTURES = 32;
const OPEN = -1;
const POSITION = -2;
export interface Match {
  from: number;
  to: number;
  /** Text, or a 1-based position for (). */
  caps: (string | number)[];
}

const CLASSES: Record<string, RegExp> = {
  a: /[A-Za-z]/, c: /[\x00-\x1f\x7f]/, d: /[0-9]/, l: /[a-z]/, p: /[!-/:-@[-`{-~]/, s: /[ \t\n\v\f\r]/, u: /[A-Z]/, w: /[A-Za-z0-9]/, x: /[0-9A-Fa-f]/, z: /\x00/,
};
function inClass(c: string, cl: string): boolean {
  const re = CLASSES[cl.toLowerCase()];
  if (!re) return c === cl;
  return re.test(c) === (cl === cl.toLowerCase());
}

const bad = (msg: string): never => {
  throw new LuaError(msg);
};

export function match(s: string, p: string, init: number, position: (msg: string) => never = bad): Match | null {
  const anchor = p[0] === "^";
  const caps: { at: number; len: number }[] = [];
  let budget = 200_000;

  const classEnd = (i: number): number => {
    const c = p[i++];
    if (c === "%") {
      if (i >= p.length) position("malformed pattern (ends with '%')");
      return i + 1;
    }
    if (c === "[") {
      if (p[i] === "^") i++;
      do {
        if (i >= p.length) position("malformed pattern (missing ']')");
        if (p[i++] === "%") i++;
      } while (p[i] !== "]");
      return i + 1;
    }
    return i;
  };
  const inSet = (c: string, i: number, end: number): boolean => {
    let yes = true;
    if (p[i + 1] === "^") {
      yes = false;
      i++;
    }
    while (++i < end) {
      if (p[i] === "%") {
        i++;
        if (inClass(c, p[i])) return yes;
      } else if (p[i + 1] === "-" && i + 2 < end) {
        i += 2;
        if (p[i - 2] <= c && c <= p[i]) return yes;
      } else if (p[i] === c) return yes;
    }
    return !yes;
  };
  const single = (i: number, pi: number, end: number): boolean => {
    if (i >= s.length) return false;
    const c = p[pi];
    if (c === ".") return true;
    if (c === "%") return inClass(s[i], p[pi + 1]);
    if (c === "[") return inSet(s[i], pi, end - 1);
    return c === s[i];
  };
  const go = (i: number, pi: number): number => {
    if (--budget < 0) position("LAB this pattern takes too many steps");
    if (pi >= p.length) return i;
    const c = p[pi];
    if (c === "(") {
      const isPos = p[pi + 1] === ")";
      if (caps.length >= MAX_CAPTURES) position("too many captures");
      caps.push({ at: i, len: isPos ? POSITION : OPEN });
      const r = go(i, pi + (isPos ? 2 : 1));
      if (r === -1) caps.pop();
      return r;
    }
    if (c === ")") {
      const l = caps.findLastIndex((x) => x.len === OPEN);
      if (l === -1) position("invalid pattern capture");
      caps[l].len = i - caps[l].at;
      const r = go(i, pi + 1);
      if (r === -1) caps[l].len = OPEN;
      return r;
    }
    if (c === "%" && p[pi + 1] === "b") {
      const [open, shut] = [p[pi + 2], p[pi + 3]];
      if (shut === undefined) position("unbalanced pattern");
      if (s[i] !== open) return -1;
      let depth = 1;
      for (let k = i + 1; k < s.length; k++) {
        if (s[k] === shut) {
          if (--depth === 0) return go(k + 1, pi + 4);
        } else if (s[k] === open) depth++;
      }
      return -1;
    }
    if (c === "%" && p[pi + 1] === "f") {
      pi += 2;
      if (p[pi] !== "[") position("missing '[' after '%f' in pattern");
      const end = classEnd(pi);
      const before = i === 0 ? "\0" : s[i - 1];
      return !inSet(before, pi, end - 1) && inSet(s[i] ?? "\0", pi, end - 1) ? go(i, end) : -1;
    }
    if (c === "%" && /\d/.test(p[pi + 1] ?? "")) {
      const cap = caps[Number(p[pi + 1]) - 1];
      if (!cap || cap.len === OPEN) return position("invalid capture index");
      const text = s.slice(cap.at, cap.at + cap.len);
      return s.startsWith(text, i) ? go(i + text.length, pi + 2) : -1;
    }
    if (c === "$" && pi === p.length - 1) return i === s.length ? i : -1;
    const end = classEnd(pi);
    const suffix = p[end];
    if (suffix === "?") {
      if (single(i, pi, end)) {
        const r = go(i + 1, end + 1);
        if (r !== -1) return r;
      }
      return go(i, end + 1);
    }
    if (suffix === "*" || suffix === "+") {
      let n = 0;
      while (single(i + n, pi, end)) n++;
      for (const least = suffix === "+" ? 1 : 0; n >= least; n--) {
        const r = go(i + n, end + 1);
        if (r !== -1) return r;
      }
      return -1;
    }
    if (suffix === "-") {
      for (;;) {
        const r = go(i, end + 1);
        if (r !== -1) return r;
        if (!single(i, pi, end)) return -1;
        i++;
      }
    }
    return single(i, pi, end) ? go(i + 1, end) : -1;
  };

  for (let at = init; at <= s.length; at++) {
    caps.length = 0;
    const to = go(at, anchor ? 1 : 0);
    if (to !== -1)
      return {
        from: at,
        to,
        caps: caps.map((c) => (c.len === POSITION ? c.at + 1 : c.len === OPEN ? position("unfinished capture") : s.slice(c.at, c.at + c.len))),
      };
    if (anchor) return null;
  }
  return null;
}

export const argCheck = (ok: boolean, n: number, msg: string): void => {
  if (!ok) throw new ArgError(n, msg);
};
