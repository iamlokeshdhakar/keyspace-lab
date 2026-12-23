/**
 * The two buffers that Redis keeps for a client.
 * In: bytes arrive in pieces, and Redis takes finished parts out of the query buffer (processMultibulkBuffer).
 * Out: a big reply waits in the output buffer while the client reads slowly (writeToClient, checkClientOutputBufferLimits).
 */
export type Kind = "info" | "good" | "bad";
export interface Entry {
  text: string;
  kind: Kind;
}
const add = (log: Entry[], text: string, kind: Kind = "info"): Entry[] => [...log, { text, kind }].slice(-60);

const message = (...parts: string[]) => `*${parts.length}\r\n${parts.map((p) => `$${p.length}\r\n${p}\r\n`).join("")}`;
export const MESSAGES = {
  one: { name: "One command", bytes: message("SET", "user:1", "John") },
  three: { name: "Three commands together", bytes: message("SET", "user:1", "John") + message("INCR", "hits") + message("GET", "user:1") },
  broken: { name: "A broken message", bytes: "*2\r\n$3\r\nGET\r\n$six\r\nuser:1\r\n" },
} as const;
export type MessageId = keyof typeof MESSAGES;

export interface Inbox {
  id: MessageId;
  /** Bytes that are still on their way. */
  coming: string;
  /** The query buffer: bytes that arrived and are not used yet. */
  buffer: string;
  /** How many parts the current command has, or null while that isn't known. */
  parts: number | null;
  /** The length of the next part, or null while that isn't known. */
  length: number | null;
  argv: string[];
  done: string[];
  closed: boolean;
  log: Entry[];
}
export const newInbox = (id: MessageId): Inbox => ({ id, coming: MESSAGES[id].bytes, buffer: "", parts: null, length: null, argv: [], done: [], closed: false, log: [] });

/** The next `size` bytes arrive, and Redis reads as far as it can. */
export function arrive(s: Inbox, size: number): Inbox {
  if (s.closed || !s.coming) return s;
  const n: Inbox = { ...s, argv: [...s.argv], done: [...s.done], coming: s.coming.slice(size), buffer: s.buffer + s.coming.slice(0, size) };
  const got = Math.min(size, s.coming.length);
  const before = n.done.length;
  n.log = add(n.log, `${got} bytes arrive.`);
  const fail = (what: string) => {
    n.closed = true;
    n.coming = "";
    n.log = add(n.log, `(error) ERR Protocol error: ${what}. Redis closes the connection.`, "bad");
  };
  for (;;) {
    if (n.length === null) {
      const end = n.buffer.indexOf("\r\n");
      if (end < 0) break;
      const line = n.buffer.slice(0, end);
      if (n.parts !== null && line[0] !== "$") return fail(`expected '$', got '${line[0]}'`), n;
      const number = Number(line.slice(1));
      if (!Number.isInteger(number)) return fail(n.parts === null ? "invalid multibulk length" : "invalid bulk length"), n;
      n.buffer = n.buffer.slice(end + 2);
      if (n.parts === null) n.parts = number;
      else n.length = number;
    } else {
      if (n.buffer.length < n.length + 2) break;
      n.argv.push(n.buffer.slice(0, n.length));
      n.buffer = n.buffer.slice(n.length + 2);
      n.length = null;
      if (n.argv.length === n.parts) {
        n.done.push(n.argv.join(" "));
        n.log = add(n.log, `The command is complete: ${n.argv.join(" ")}. Redis runs it.`, "good");
        n.argv = [];
        n.parts = null;
      }
    }
  }
  if (n.done.length === before || n.parts !== null || n.buffer) n.log = add(n.log, "A command is not complete yet. Redis keeps what it has, and serves other clients until more bytes arrive.");
  return n;
}

/** Room for data on the way, in the memory of the two operating systems. An assumption of the lab. */
export const ROAD = 100;
export const BIG = 200;
export const LIMIT = 500;
export interface Outbox {
  /** KB in the output buffer of Redis. */
  buffer: number;
  /** KB that Redis has given to the operating system and the client has not read. */
  road: number;
  read: number;
  limit: boolean;
  closed: boolean;
  log: Entry[];
}
export const newOutbox = (): Outbox => ({ buffer: 0, road: 0, read: 0, limit: false, closed: false, log: [] });
export type OutAction = { type: "ask" } | { type: "read" } | { type: "other" } | { type: "limit"; on: boolean } | { type: "reset" };

/** Redis hands over as much as the operating system takes. */
const send = (s: Outbox): Outbox => {
  const n = Math.min(s.buffer, ROAD - s.road);
  return { ...s, buffer: s.buffer - n, road: s.road + n };
};
export function out(s: Outbox, a: OutAction): Outbox {
  const say = (n: Outbox, text: string, kind: Kind = "info"): Outbox => ({ ...n, log: add(n.log, text, kind) });
  switch (a.type) {
    case "reset":
      return newOutbox();
    case "limit":
      return a.on === s.limit ? s : say({ ...s, limit: a.on }, a.on ? `The limit is now ${LIMIT} KB. Redis checks it when it adds the next answer.` : "There is no limit now. That is the normal setting for normal clients.");
    case "other":
      return say(s, "Another client sends PING and gets PONG at once. The slow client doesn't hold it up.", "good");
    case "ask": {
      if (s.closed) return s;
      const full = s.buffer + BIG;
      if (s.limit && full >= LIMIT) return say({ ...s, buffer: 0, road: 0, closed: true }, `${full} KB would wait in the output buffer. That is over the limit, so Redis closes the connection and frees the memory.`, "bad");
      const n = send({ ...s, buffer: full });
      return say(n, `GET report: Redis puts ${BIG} KB into the output buffer. ${n.buffer ? `${n.buffer} KB have to wait there, because the way to the client is full.` : "All of it can go out."}`, n.buffer ? "info" : "good");
    }
    case "read": {
      if (s.closed || !s.road) return s;
      const n = send({ ...s, read: s.read + s.road, road: 0 });
      return say(n, `The client reads ${s.road} KB. Now there is room again${n.road ? `, and Redis sends ${n.road} KB more` : ""}.`, n.buffer ? "info" : "good");
    }
  }
}
