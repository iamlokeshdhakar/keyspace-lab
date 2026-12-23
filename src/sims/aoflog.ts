/**
 * What Redis writes to the append-only file for a command. Read from the log of a Redis 7.0.15 server;
 * the rewriting is in t_string.c (SET, INCRBYFLOAT), t_set.c (SPOP) and expire.c.
 */
export const NOW = 1_798_000_000_000;
export interface Sent {
  send: string;
  answer: string;
  /** What goes to the log, or null for nothing. */
  log: string | null;
  why: string;
}
export const SENT: Sent[] = [
  { send: "SET city Pune", answer: "OK", log: "SET city Pune", why: "The command changes data, and it gives the same result every time. So Redis writes it as it is." },
  { send: "GET city", answer: '"Pune"', log: null, why: "A read changes nothing, so there is nothing to write down." },
  { send: "SET code 77 EX 60", answer: "OK", log: `SET code 77 PXAT ${NOW + 60_000}`, why: '"In 60 seconds" would mean something else when the log is read tomorrow. So Redis writes the exact moment.' },
  { send: "SPOP colours", answer: '"red"', log: "SREM colours red", why: "SPOP takes a member by chance. The next time it could be another one. So the log says which one it was." },
  { send: "INCRBYFLOAT price 0.5", answer: '"3"', log: "SET price 3 KEEPTTL", why: "Another computer could round a little differently. So Redis writes the result, and not the calculation." },
  { send: "DEL nothing-here", answer: "(integer) 0", log: null, why: "There was no such key, so nothing changed." },
];
/** The bytes of a command in the form of RESP, in which the log is written. */
export function resp(cmd: string): string {
  const a = cmd.split(" ");
  return `*${a.length}\r\n${a.map((x) => `$${x.length}\r\n${x}\r\n`).join("")}`;
}

/** A log with eight commands INCR views, and what a start does with it (loadSingleAppendOnlyFile in aof.c). */
export type Damage = "none" | "end" | "middle";
export interface RepairState {
  damage: Damage;
  /** Complete commands before the damage, and all commands that are still in the file. */
  good: number;
  total: number;
  truncated: boolean;
  views: number | null;
  text: string;
}
const ALL = 8;
export const REPAIR_START: RepairState = { damage: "none", good: ALL, total: ALL, truncated: true, views: null, text: "Redis is stopped. The log is complete." };
export type RepairAction = "end" | "middle" | "start" | "fix" | "setting";
export function repair(s: RepairState, a: RepairAction): RepairState {
  switch (a) {
    case "setting":
      return { ...s, truncated: !s.truncated, views: null, text: `The setting aof-load-truncated is ${s.truncated ? "no" : "yes"} now.` };
    case "end":
      return { ...REPAIR_START, truncated: s.truncated, damage: "end", good: ALL - 1, text: "The power was cut while Redis was writing the last command. Its end is missing." };
    case "middle":
      return { ...REPAIR_START, truncated: s.truncated, damage: "middle", good: 4, text: "The disk has a fault. The fifth command is unreadable now. The three commands after it are fine." };
    case "fix":
      return s.damage === "none"
        ? { ...s, text: "redis-check-aof found no problem. It changed nothing." }
        : { ...s, damage: "none", total: s.good, views: null, text: `redis-check-aof --fix cut the file after command ${s.good}. ${s.damage === "middle" ? "The three good commands after the damage are gone too." : "Only the incomplete command is gone."}` };
    case "start":
      if (s.damage === "none") return { ...s, views: s.good, text: `Redis started and ran ${s.good} commands. views is ${s.good}.` };
      if (s.damage === "end" && s.truncated) return { ...s, damage: "none", total: s.good, views: s.good, text: `Redis started. It wrote a warning to its own log, cut off the incomplete command and ran the other ${s.good}. views is ${s.good}.` };
      return { ...s, views: null, text: s.damage === "end" ? 'Redis did not start. It says: "Unexpected end of file reading the append only file".' : 'Redis did not start. It says: "Bad file format reading the append only file". It can\'t know what else is wrong, so you have to decide.' };
  }
}
