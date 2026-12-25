/**
 * One price in a cache, `price:42`, with a database next to it. The first half follows six ways to use the cache through reads,
 * changes, time and failures. The second half repeats the two well-known races step by step. It also counts, for every possible
 * order of the steps, how often the cache keeps an old price.
 */

/* ------------------------------------------------------------ strategies */

export type CStrategy = "aside" | "read-through" | "write-through" | "write-behind" | "write-around" | "refresh-ahead";
export const C_STRATEGIES: [CStrategy, string][] = [
  ["aside", "Cache-aside"],
  ["read-through", "Read-through"],
  ["write-through", "Write-through"],
  ["write-behind", "Write-behind"],
  ["write-around", "Write-around"],
  ["refresh-ahead", "Refresh-ahead"],
];
export const CACHE_TTL = 30;
export const FLUSH_EVERY = 5;

export interface CacheState {
  strategy: CStrategy;
  time: number;
  next: number;
  db: { value: number; up: boolean };
  cache: { value: number; expiresAt: number } | null;
  /** Writes acknowledged to the application but not yet in the database (write-behind). */
  pending: number[];
  /** The newest value anyone was told was saved. */
  truth: number;
  stats: { reads: number; hits: number; dbReads: number; dbWrites: number; stale: number; lost: number; failed: number };
  log: { at: number; text: string; kind: "info" | "good" | "bad" }[];
}
export type CacheAction =
  | { type: "read" }
  | { type: "write" }
  | { type: "tick"; seconds: number }
  | { type: "outside" }
  | { type: "restart" }
  | { type: "db"; up: boolean }
  | { type: "strategy"; strategy: CStrategy }
  | { type: "reset" };

export const initCache = (strategy: CStrategy = "aside"): CacheState => ({
  strategy,
  time: 0,
  next: 101,
  db: { value: 100, up: true },
  cache: null,
  pending: [],
  truth: 100,
  stats: { reads: 0, hits: 0, dbReads: 0, dbWrites: 0, stale: 0, lost: 0, failed: 0 },
  log: [{ at: 0, text: "The price in the database is 100. The cache is empty.", kind: "info" }],
});

const writesDbFirst = (s: CStrategy) => s !== "write-behind";

export function cacheReducer(s: CacheState, a: CacheAction): CacheState {
  const log = (x: CacheState, text: string, kind: "info" | "good" | "bad" = "info"): CacheState => ({ ...x, log: [...x.log, { at: x.time, text, kind }].slice(-40) });
  const st = (x: CacheState, d: Partial<CacheState["stats"]>): CacheState => ({ ...x, stats: { ...x.stats, ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, x.stats[k as keyof CacheState["stats"]] + (v ?? 0)])) } });
  const live = (x: CacheState) => (x.cache && x.time < x.cache.expiresAt ? x.cache : null);
  switch (a.type) {
    case "reset":
      return initCache(s.strategy);
    case "strategy":
      return initCache(a.strategy);
    case "db":
      return log({ ...s, db: { ...s.db, up: a.up } }, a.up ? "The database is back." : "The database doesn't answer any more.", a.up ? "good" : "bad");
    case "outside": {
      const v = s.next;
      return log({ ...s, next: v + 1, truth: v, db: { ...s.db, value: v } }, `Another program writes the price ${v} into the database. Nobody tells the cache.`, "bad");
    }
    case "restart": {
      const lost = s.pending.length;
      let n: CacheState = { ...s, cache: null, pending: [] };
      if (lost) n = st(n, { lost });
      return log(n, lost ? `The cache starts again and is empty. ${lost} ${lost === 1 ? "change is" : "changes are"} lost, although the user has already read "saved".` : "The cache starts again and is empty. No change was waiting in it.", lost ? "bad" : "info");
    }
    case "tick": {
      let n: CacheState = { ...s, time: s.time + a.seconds };
      if (s.strategy === "write-behind" && n.pending.length && n.db.up && Math.floor(n.time / FLUSH_EVERY) > Math.floor(s.time / FLUSH_EVERY)) {
        const last = n.pending[n.pending.length - 1];
        n = log(st({ ...n, db: { ...n.db, value: last }, pending: [] }, { dbWrites: 1 }), `${n.pending.length} waiting ${n.pending.length === 1 ? "change goes" : "changes go"} to the database as one write: the price is ${last}.`, "good");
      }
      if (s.cache && s.time < s.cache.expiresAt && n.time >= s.cache.expiresAt) n = log(n, "The time of the copy is over. Redis removes it.");
      return n;
    }
    case "read": {
      let n = st(s, { reads: 1 });
      const c = live(n);
      if (c) {
        const stale = c.value !== n.truth;
        n = st(n, { hits: 1, stale: stale ? 1 : 0 });
        n = log(n, `GET price:42 gives ${c.value}.${stale ? ` But the newest price is ${n.truth}, so this one is old.` : ""}`, stale ? "bad" : "good");
        if (n.strategy === "refresh-ahead" && c.expiresAt - n.time <= CACHE_TTL / 4 && n.db.up) {
          n = st({ ...n, cache: { value: n.db.value, expiresAt: n.time + CACHE_TTL } }, { dbReads: 1 });
          n = log(n, `Less than a quarter of the time was left. So the program loads the price again in the background: ${n.db.value}.`);
        }
        return n;
      }
      if (!n.db.up) return log(st(n, { failed: 1 }), "The price isn't in the cache, and the database doesn't answer. The read fails.", "bad");
      const v = n.db.value;
      const who = n.strategy === "aside" || n.strategy === "write-around" || n.strategy === "refresh-ahead" ? "The program" : "The library";
      n = st({ ...n, cache: { value: v, expiresAt: n.time + CACHE_TTL } }, { dbReads: 1, stale: v !== n.truth ? 1 : 0 });
      return log(n, `Not in the cache. ${who} reads ${v} from the database and sends SET price:42 ${v} EX ${CACHE_TTL}.${v !== n.truth ? ` The newest price, ${n.truth}, hasn't reached the database.` : ""}`, v !== n.truth ? "bad" : "info");
    }
    case "write": {
      const v = s.next;
      let n: CacheState = { ...s, next: v + 1 };
      if (writesDbFirst(n.strategy) && !n.db.up) return log(st(n, { failed: 1 }), `The change to ${v} fails, because the database doesn't answer. The user gets an error.`, "bad");
      switch (n.strategy) {
        case "aside":
        case "read-through":
        case "refresh-ahead":
          n = st({ ...n, db: { ...n.db, value: v }, cache: null, truth: v }, { dbWrites: 1 });
          return log(n, `The database gets ${v}. Then DEL price:42. The next read loads the new price.`, "good");
        case "write-through":
          n = st({ ...n, db: { ...n.db, value: v }, cache: { value: v, expiresAt: n.time + CACHE_TTL }, truth: v }, { dbWrites: 1 });
          return log(n, `The database gets ${v}, and SET price:42 ${v} changes the copy. Only then the user reads "saved".`, "good");
        case "write-around":
          n = st({ ...n, db: { ...n.db, value: v }, truth: v }, { dbWrites: 1 });
          return log(n, `The database gets ${v}. Nobody touches the cache${live(n) ? `, so it says ${live(n)!.value} until its time is over` : ""}.`, live(n) ? "bad" : "info");
        case "write-behind":
          n = { ...n, cache: { value: v, expiresAt: n.time + CACHE_TTL }, pending: [...n.pending, v], truth: v };
          return log(n, `SET price:42 ${v}, and the user reads "saved" at once. The database gets it a little later.`);
      }
    }
  }
}

/* ------------------------------------------------------------------ races */

export type Policy = "delete" | "update" | "versioned";
export type RaceScenario = "reader-writer" | "two-writers";
export interface RaceWorld {
  db: { value: number; version: number };
  cache: { value: number; version: number } | null;
  /** What the reader got from the database, between its two steps. */
  read: { value: number; version: number } | null;
  /** The reader's GET found nothing, so it will fill the cache. */
  missed: boolean;
  /** What each writer stored in the database, with the version the database gave it. */
  wrote: Record<string, { value: number; version: number }>;
  notes: string[];
}
export interface Step {
  actor: string;
  label: string;
  run: (w: RaceWorld, policy: Policy, delFails: boolean) => RaceWorld;
}
const note = (w: RaceWorld, text: string): RaceWorld => ({ ...w, notes: [...w.notes, text] });
/** Writer's second step under each policy. */
const invalidate = (actor: string): Step => ({
  actor,
  label: `${actor}: tell the cache`,
  run: (w, policy, delFails) => {
    const mine = w.wrote[actor];
    if (policy === "delete") return delFails ? note(w, `${actor}: DEL price:42 is lost on the way.`) : note({ ...w, cache: null }, `${actor}: DEL price:42.`);
    if (policy === "update") return note({ ...w, cache: { ...mine } }, `${actor}: SET price:42 ${mine.value}.`);
    if (w.cache && w.cache.version >= mine.version) return note(w, `${actor}: version ${w.cache.version} is in the cache already, so the script changes nothing.`);
    return note({ ...w, cache: { ...mine } }, `${actor}: the script stores ${mine.value} with version ${mine.version}.`);
  },
});
const dbWrite = (actor: string, v: number): Step => ({
  actor,
  label: `${actor}: write ${v} into the database`,
  run: (w) => {
    const row = { value: v, version: w.db.version + 1 };
    return note({ ...w, db: row, wrote: { ...w.wrote, [actor]: row } }, `${actor}: the database has ${v} now, version ${row.version}.`);
  },
});

export function raceSteps(scenario: RaceScenario): Step[][] {
  if (scenario === "two-writers") return [[dbWrite("B", 1), invalidate("B")], [dbWrite("C", 2), invalidate("C")]];
  return [
    [
      { actor: "A", label: "A: GET price:42", run: (w) => (w.cache ? note({ ...w, missed: false }, `A: found ${w.cache.value} in the cache.`) : note({ ...w, missed: true }, "A: not in the cache.")) },
      { actor: "A", label: "A: read the database", run: (w) => note({ ...w, read: { ...w.db } }, `A: the database says ${w.db.value} (version ${w.db.version}).`) },
      {
        actor: "A",
        label: "A: put it into the cache",
        run: (w, policy) => {
          if (!w.missed || !w.read) return note(w, "A: it was in the cache, so there is nothing to do.");
          if (policy === "versioned" && w.cache && w.cache.version >= w.read.version) return note(w, `A: the script refuses version ${w.read.version}, because version ${w.cache.version} is in the cache.`);
          return note({ ...w, cache: { ...w.read } }, `A: SET price:42 ${w.read.value}.`);
        },
      },
    ],
    [dbWrite("B", 1), invalidate("B")],
  ];
}
export const initRace = (): RaceWorld => ({ db: { value: 0, version: 0 }, cache: null, read: null, missed: false, wrote: {}, notes: [] });
/** The cache has a price that the database no longer has. It stays until its time is over. */
export const isStale = (w: RaceWorld) => w.cache !== null && w.cache.value !== w.db.value;

/** Replays an order of actors, like [0, 1, 0, 0, 1]: index into raceSteps. */
export function replay(scenario: RaceScenario, order: number[], policy: Policy, delFails = false): RaceWorld {
  const steps = raceSteps(scenario);
  const next = steps.map(() => 0);
  let w = initRace();
  for (const who of order) {
    const s = steps[who][next[who]++];
    if (s) w = s.run(w, policy, delFails);
  }
  return w;
}
/** Every way to interleave the two actors, keeping each one's own order. */
export function interleavings(a: number, b: number): number[][] {
  if (a === 0) return [new Array(b).fill(1)];
  if (b === 0) return [new Array(a).fill(0)];
  return [...interleavings(a - 1, b).map((o) => [0, ...o]), ...interleavings(a, b - 1).map((o) => [1, ...o])];
}
export function countStale(scenario: RaceScenario, policy: Policy, delFails = false): { stale: number; total: number } {
  const [x, y] = raceSteps(scenario);
  const all = interleavings(x.length, y.length);
  return { stale: all.filter((o) => isStale(replay(scenario, o, policy, delFails))).length, total: all.length };
}
