import type { MiniRedis } from "@/engine/redis";

interface Base {
  id: string;
  lesson: string;
  title: string;
  prompt: string;
  hint: string;
}
export interface TerminalChallenge extends Base {
  type: "terminal";
  setup: string[];
  goals: { label: string; ok: (r: MiniRedis, history: string[]) => boolean }[];
  /** One way to solve it. Tests replay this and expect every goal to pass. */
  solution: string[];
}
export interface AnswerChallenge extends Base {
  type: "answer";
  unit?: string;
  /** A text says what is wrong with the way the answer is written, for example a wrong unit. */
  ok: (answer: string, unit?: string) => boolean | string;
  solution: string;
  explain: string;
}
export interface ChoiceChallenge extends Base {
  type: "choice";
  items: { text: string; options: string[]; answer: string; why: string }[];
}
export interface OrderChallenge extends Base {
  type: "order";
  /** In the right order. The page shuffles them. */
  steps: string[];
  explain: string;
}
export type Challenge = TerminalChallenge | AnswerChallenge | ChoiceChallenge | OrderChallenge;

/** Units with other ways to write them. Everything else is a thing that is counted, like "pages". */
const UNITS: Record<string, string[]> = {
  bytes: ["b", "byte"],
  ms: ["msec", "millisecond", "milliseconds"],
  seconds: ["s", "sec", "second"],
  "%": ["percent"],
  MB: ["megabyte", "megabytes"],
};
/**
 * Checks a number. "1024", "1,024", "1 024", "about 1024" and "1,024 bytes" are the same answer.
 * Another unit is never converted: 1 KB can mean 1,000 or 1,024 bytes.
 */
export const near = (n: number, tol = 0) => (s: string, unit = ""): boolean | string => {
  const only = !unit ? "Type only the number." : unit in UNITS ? `Type only the number, in ${unit === "%" ? "percent" : unit}.` : `Type only the number of ${unit}.`;
  const m = /^(?:=|~|≈|about\b|approximately\b)?\s*(-?)([\d.,\s'’_]*\d)\s*(.*)$/i.exec(s.trim());
  if (!m) return only;
  const [, sign, digits, rest] = m;
  const said = rest.trim().toLowerCase().replace(/\.$/, "");
  const own = unit.toLowerCase();
  if (said && !(own && [own, own.replace(/s$/, ""), ...(UNITS[unit] ?? [])].includes(said))) return only;
  const right = (x: string) => Math.abs(Number(sign + x) - n) <= tol;
  if (/^(\d+|\d{1,3}([,\s'’_]\d{3})+)(\.\d+)?$/.test(digits)) {
    const plain = digits.replace(/[^\d.]/g, "");
    if (!right(plain) && /^\d{1,3}\.\d{3}$/.test(plain) && right(plain.replace(".", ""))) return "Here, a point starts the decimals. Write big numbers without a point.";
    return right(plain);
  }
  // In many languages 1.55 is written 1,55. Reading it as 155 would be wrong.
  if (/^\d+,\d+$/.test(digits)) return `Write decimals with a point, not with a comma: ${digits.replace(",", ".")}`;
  return only;
};
export const enc = (r: MiniRedis, k: string) => r.lookup(k, "peek")?.value.enc;
export const ran = (h: string[], re: RegExp) => h.some((l) => re.test(l));
export const str = (r: MiniRedis, k: string) => {
  const v = r.lookup(k, "peek")?.value;
  return v?.type === "string" ? v.s : undefined;
};
export const members = (r: MiniRedis, k: string) => {
  const v = r.lookup(k, "peek")?.value;
  return v?.type === "set" ? r.setMembers(v).slice().sort() : [];
};
export const items = (r: MiniRedis, k: string) => {
  const v = r.lookup(k, "peek")?.value;
  return v?.type === "list" ? r.listItems(v) : [];
};
export const zitems = (r: MiniRedis, k: string) => {
  const v = r.lookup(k, "peek")?.value;
  return v?.type === "zset" ? r.zsetItems(v) : [];
};
