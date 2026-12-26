/**
 * The content of the architecture explorer. Every statement says what it rests on.
 *
 * A source is one string: a place, a colon, and words copied from it.
 *   "management/persistence: words from the page"      a page of the official documentation
 *   "redis.conf: words from the comments"              the settings file, which the documentation names as its own reference
 *   "server.c processCommand: words from the code"     a file of the source code, and the place in it
 * scripts/verify-architecture.mjs finds the section or the line, checks that the words stand there, and writes the links.
 */
export type Kind = "documented" | "code" | "simplified";
export interface Fact {
  kind: Kind;
  text: string;
  src: string[];
}
export const isCode = (src: string) => /^[\w/.-]+\.[ch](?: [\w ]+)?: /.test(src);

/** A statement with its sources. The documentation counts more than the code: one page is enough to call it documented. */
export const f = (text: string, ...src: string[]): Fact => ({ kind: !src.length ? "simplified" : src.every(isCode) ? "code" : "documented", text, src });
/** Our own simplified picture. A source may stand beside it, but the words go beyond it. */
export const own = (text: string, ...src: string[]): Fact => ({ kind: "simplified", text, src });

export const LAYERS = {
  access: { name: "Clients and network", means: "How commands get in and answers get out" },
  engine: { name: "Command engine", means: "What runs the commands and the regular jobs" },
  keyspace: { name: "Keyspace", means: "How a key is found" },
  types: { name: "Data types and structures", means: "How a value lies in memory" },
  memory: { name: "Memory", means: "What keeps memory in bounds" },
  disk: { name: "Persistence", means: "What survives a restart" },
  servers: { name: "Several servers", means: "Copies, failover and Cluster" },
  programs: { name: "Programs and messages", means: "Transactions, scripts, modules and messages" },
} as const;
export type Layer = keyof typeof LAYERS;

export interface Part {
  id: string;
  name: string;
  layer: Layer;
  /** One line for lists and for the start of the panel. */
  line: string;
  what: Fact[];
  why: Fact[];
  how: Fact[];
  inside: Fact[];
  /** Performance and design. */
  mind: Fact[];
  /** Name and what it does. The default comes from the source code, and a third entry replaces it where that needs words. */
  settings?: [name: string, does: string, value?: string][];
  lessons: string[];
  labs?: string[];
}
/** A connection reads as a sentence: from, says, to. */
export interface Link {
  from: string;
  to: string;
  says: string;
  kind: Kind;
  src: string[];
}
export type Rect = [left: number, top: number, width: number, height: number];
/** One box in a view. The same part can stand in a view more than once, such as three nodes. */
export interface Box {
  key: string;
  part: string;
  label?: string;
  wide: Rect;
  tall: Rect;
}
export interface Frame {
  name: string;
  layer: Layer;
  wide: Rect;
  tall: Rect;
  /** The name stands at the right end in the wide picture, because an arrow comes in at the left. */
  right?: true;
}
export interface Arrow {
  from: string;
  to: string;
  /** Points the line goes through. */
  wide?: [number, number][];
  tall?: [number, number][];
  /** Left out on a phone, where it would run over other boxes. The panel still names the connection. */
  wideOnly?: true;
}
export interface View {
  id: string;
  name: string;
  asks: string;
  line: string;
  scope: string[];
  size: { wide: [number, number]; tall: [number, number] };
  frames: Frame[];
  boxes: Box[];
  arrows: Arrow[];
}
export interface Step {
  title: string;
  facts: Fact[];
  /** Boxes that light up. */
  on: string[];
  /** Boxes the data moves through, in order. */
  move?: string[];
  /** Boxes that are out of order in this step. */
  down?: string[];
  /** Boxes that have another role in this step, such as a replica that has become the primary. */
  now?: Record<string, string>;
}
export interface Flow {
  id: string;
  question: string;
  short: string;
  view: string;
  steps: Step[];
}
/** Something the documentation doesn't explain, the words we searched all of it for, and what the source code says. */
export interface Gap {
  id: string;
  topic: string;
  text: string;
  searched: string[];
  /** Pages where the words occur without an explanation. */
  seen: string[];
  part: string;
  lesson?: string;
}
