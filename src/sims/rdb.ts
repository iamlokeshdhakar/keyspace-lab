/** Snapshot persistence: fork, copy-on-write by page, atomic rename, recovery. */
export const KEYS_PER_PAGE = 4;

export interface RdbState {
  up: boolean;
  data: Record<string, string>;
  /** Changes since the last completed save (server.dirty). */
  dirty: number;
  /** The dump.rdb on disk, or null. */
  dump: { data: Record<string, string>; at: number } | null;
  child: {
    frozen: Record<string, string>;
    pages: number;
    written: number;
    /** Pages the parent had to copy because it wrote to them during the save. */
    copied: number[];
    dirtyAtFork: number;
  } | null;
  time: number;
  log: { at: number; text: string; kind: "info" | "good" | "bad" }[];
  lost: string[] | null;
}

export function pageOf(key: string, data: Record<string, string>): number {
  return Math.floor(Object.keys(data).indexOf(key) / KEYS_PER_PAGE);
}
export function pageCount(data: Record<string, string>): number {
  return Math.ceil(Object.keys(data).length / KEYS_PER_PAGE);
}

export function initRdb(): RdbState {
  const data: Record<string, string> = {};
  for (let i = 1; i <= 16; i++) data[`k${i}`] = "v1";
  return { up: true, data, dirty: 16, dump: null, child: null, time: 0, log: [{ at: 0, text: "The server is running. A program has just added 16 keys, k1 to k16. They are not in any file yet.", kind: "info" }], lost: null };
}

export type RdbAction =
  | { type: "write"; key: string }
  | { type: "add" }
  | { type: "bgsave" }
  | { type: "tick" }
  | { type: "crash" }
  | { type: "restart" }
  | { type: "reset" };

const pages = (n: number) => `${n} page${n === 1 ? "" : "s"}`;
const bump = (v: string) => `v${Number(v.slice(1)) + 1}`;

export function rdbReducer(s: RdbState, a: RdbAction): RdbState {
  const log = (text: string, kind: "info" | "good" | "bad" = "info") => [...s.log, { at: s.time, text, kind }].slice(-40);
  switch (a.type) {
    case "reset":
      return initRdb();
    case "write": {
      if (!s.up) return s;
      const data = { ...s.data, [a.key]: bump(s.data[a.key] ?? "v0") };
      let child = s.child;
      let text = `SET ${a.key} ${data[a.key]}`;
      if (child) {
        const page = Math.floor(Object.keys(child.frozen).indexOf(a.key) / KEYS_PER_PAGE);
        if (a.key in child.frozen && !child.copied.includes(page)) {
          child = { ...child, copied: [...child.copied, page] };
          text += `. This was the first change on page ${page + 1} since the save began, so Linux copied the page.`;
        }
      }
      return { ...s, data, dirty: s.dirty + 1, child, log: log(text), lost: null };
    }
    case "add": {
      if (!s.up) return s;
      const n = Math.max(0, ...Object.keys(s.data).map((k) => Number(k.slice(1)))) + 1;
      if (Object.keys(s.data).length >= 32) return { ...s, log: log("The lab has room for 32 keys, and they are all used.") };
      return { ...s, data: { ...s.data, [`k${n}`]: "v1" }, dirty: s.dirty + 1, log: log(`SET k${n} v1`), lost: null };
    }
    case "bgsave":
      if (!s.up) return s;
      if (s.child) return { ...s, log: log("ERR Background save already in progress", "bad") };
      return {
        ...s,
        child: { frozen: { ...s.data }, pages: pageCount(s.data), written: 0, copied: [], dirtyAtFork: s.dirty },
        log: log("BGSAVE: Redis made a child process. For now, both of them use the same pages of memory."),
      };
    case "tick": {
      const time = s.time + 1;
      if (!s.child) return { ...s, time };
      const written = s.child.written + 1;
      if (written < s.child.pages) return { ...s, time, child: { ...s.child, written } };
      return {
        ...s,
        time,
        child: null,
        dirty: s.dirty - s.child.dirtyAtFork,
        dump: { data: s.child.frozen, at: time },
        log: log(`The save is complete. The child renamed its temporary file to dump.rdb. It holds ${Object.keys(s.child.frozen).length} keys. Linux had to copy ${pages(s.child.copied.length)}.`, "good"),
      };
    }
    case "crash":
      if (!s.up) return s;
      return {
        ...s,
        up: false,
        child: null,
        log: log(s.child ? `The server crashed during a save. The temporary file was not finished, so Redis will not use it. ${s.dump ? "The older dump.rdb is still there." : "There is no older dump.rdb."}` : "The server crashed. Everything in memory is gone.", "bad"),
      };
    case "restart": {
      if (s.up) return s;
      const data = s.dump ? { ...s.dump.data } : {};
      const lost = Object.keys(s.data).filter((k) => data[k] !== s.data[k]);
      return {
        ...s,
        up: true,
        data,
        dirty: 0,
        lost,
        log: log(
          s.dump ? `Redis started and loaded ${Object.keys(data).length} keys from dump.rdb. ${lost.length ? `${lost.length} key${lost.length === 1 ? " is" : "s are"} missing or old.` : "Nothing is missing."}` : "Redis started. There is no dump.rdb, so it has no data.",
          lost.length ? "bad" : "good",
        ),
      };
    }
  }
}
