import { fromBytes, repr } from "./util";

export type Reply =
  | { t: "status"; v: string }
  | { t: "error"; v: string }
  | { t: "int"; v: bigint }
  | { t: "bulk"; v: string }
  | { t: "double"; v: string }
  | { t: "nil" }
  | { t: "nilarray" }
  | { t: "array"; v: Reply[] }
  | { t: "set"; v: Reply[] }
  | { t: "map"; v: [Reply, Reply][] }
  /** Multi-line text such as INFO: a bulk string on the wire, printed raw by redis-cli. */
  | { t: "verbatim"; v: string };

export const OK: Reply = { t: "status", v: "OK" };
export const NIL: Reply = { t: "nil" };
export const err = (v: string): Reply => ({ t: "error", v });
export const int = (v: number | bigint | boolean): Reply => ({ t: "int", v: BigInt(v) });
export const bulk = (v: string): Reply => ({ t: "bulk", v });
export const arr = (v: Reply[]): Reply => ({ t: "array", v });
export const bulks = (v: string[]): Reply => arr(v.map(bulk));

/** Prints a reply the way an interactive redis-cli (RESP2) does. */
export function formatReply(r: Reply, prefix = ""): string {
  switch (r.t) {
    case "status":
      return r.v;
    case "error":
      return `(error) ${r.v}`;
    case "int":
      return `(integer) ${r.v}`;
    case "bulk":
      return repr(r.v);
    case "double":
      return repr(r.v);
    case "verbatim":
      return fromBytes(r.v).replace(/\r\n/g, "\n").trimEnd();
    case "nil":
      return "(nil)";
    case "nilarray":
      return "(nil)";
    case "map":
      return formatReply(arr(r.v.flat()), prefix);
    case "set":
      return formatReply(arr(r.v), prefix);
    case "array": {
      if (r.v.length === 0) return "(empty array)";
      const width = String(r.v.length).length;
      return r.v
        .map((x, i) => {
          const label = `${String(i + 1).padStart(width)}) `;
          return (i === 0 ? "" : prefix) + label + formatReply(x, prefix + " ".repeat(label.length));
        })
        .join("\n");
    }
  }
}

/** Serialises a reply as it travels on the wire. */
export function encodeReply(r: Reply, proto: 2 | 3 = 2): string {
  switch (r.t) {
    case "status":
      return `+${r.v}\r\n`;
    case "error":
      return `-${r.v}\r\n`;
    case "int":
      return `:${r.v}\r\n`;
    case "bulk":
    case "verbatim":
      if (r.t === "verbatim" && proto === 3) return `=${r.v.length + 4}\r\ntxt:${r.v}\r\n`;
      return `$${r.v.length}\r\n${r.v}\r\n`;
    case "double":
      return proto === 3 ? `,${r.v}\r\n` : `$${r.v.length}\r\n${r.v}\r\n`;
    case "nil":
      return proto === 3 ? "_\r\n" : "$-1\r\n";
    case "nilarray":
      return proto === 3 ? "_\r\n" : "*-1\r\n";
    case "array":
      return `*${r.v.length}\r\n${r.v.map((x) => encodeReply(x, proto)).join("")}`;
    case "set":
      return `${proto === 3 ? "~" : "*"}${r.v.length}\r\n${r.v.map((x) => encodeReply(x, proto)).join("")}`;
    case "map":
      return `${proto === 3 ? `%${r.v.length}` : `*${r.v.length * 2}`}\r\n${r.v
        .flat()
        .map((x) => encodeReply(x, proto))
        .join("")}`;
  }
}

/** A command as redis-cli sends it: an array of bulk strings. */
export function encodeCommand(argv: string[]): string {
  return `*${argv.length}\r\n${argv.map((a) => `$${a.length}\r\n${a}\r\n`).join("")}`;
}
