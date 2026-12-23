/** One server from start to stop, with a counter as its only data. The rules were tried on a real server. */
export const STAGES = ["Off", "Reads its settings", "Opens its port", "Loads the saved data", "Ready"] as const;
export type Stop = "shutdown" | "sigterm" | "nosave" | "crash";
export interface Entry {
  text: string;
  kind: "info" | "good" | "bad";
}
export interface Life {
  /** Position in STAGES. */
  stage: number;
  /** The value of the key `visits` in memory. */
  memory: number;
  /** The value in dump.rdb, or null when there is no file. */
  file: number | null;
  lost: number;
  /** At least one rule for snapshots (the setting save). */
  snapshots: boolean;
  log: Entry[];
}
export type LifeAction = { type: "next" } | { type: "ping" } | { type: "visit" } | { type: "stop"; how: Stop } | { type: "snapshots"; on: boolean } | { type: "reset" };
export const READY = STAGES.length - 1;
export const newLife = (): Life => ({ stage: 0, memory: 0, file: null, lost: 0, snapshots: true, log: [] });

const visits = (n: number) => `${n} visit${n === 1 ? "" : "s"}`;
const say = (s: Life, text: string, kind: Entry["kind"] = "info"): Life => ({ ...s, log: [...s.log, { text, kind }].slice(-60) });

/** What a client hears while the server isn't ready. */
function early(s: Life, command: string): Life {
  if (s.stage < 2) return say(s, `${command}: Could not connect. Connection refused. Nobody listens on the port.`, "bad");
  if (s.stage === 2) return say(s, `${command}: The connection opens, but no answer comes yet.`, "bad");
  return say(s, `${command}: (error) LOADING Redis is loading the dataset in memory`, "bad");
}

export function life(s: Life, a: LifeAction): Life {
  switch (a.type) {
    case "reset":
      return newLife();
    case "snapshots":
      return s.snapshots === a.on ? s : say({ ...s, snapshots: a.on }, a.on ? "Setting: save 3600 1 300 100 60 10000. Redis saves snapshots." : 'Setting: save "". Redis saves no snapshots.');
    case "next": {
      const stage = s.stage + 1;
      if (stage > READY) return s;
      const next = { ...s, stage };
      if (stage === 1) return say(next, "The process has started. Redis reads its settings.");
      if (stage === 2) return say(next, "The port is open. Clients can connect.");
      if (stage === 3) return say(next, s.file === null ? "There is no dump.rdb, so there is nothing to load." : `Redis loads dump.rdb. It contains ${visits(s.file)}.`);
      return say({ ...next, memory: s.file ?? 0 }, "Ready to accept connections", "good");
    }
    case "ping":
      return s.stage < READY ? early(s, "PING") : say(s, "PING: PONG", "good");
    case "visit":
      return s.stage < READY ? early(s, "INCR visits") : say({ ...s, memory: s.memory + 1 }, `INCR visits: (integer) ${s.memory + 1}`);
    case "stop": {
      if (s.stage === 0) return s;
      const off = { ...s, stage: 0, memory: 0 };
      if (s.stage < READY) return say(off, "The process ends during the start. The file on the disk stays as it was.");
      const gone = s.memory - (s.file ?? 0);
      if ((a.how === "shutdown" || a.how === "sigterm") && s.snapshots) {
        const first = a.how === "sigterm" ? say(off, "Redis receives SIGTERM and begins to shut down.") : off;
        return say({ ...first, file: s.memory }, `Redis saves ${visits(s.memory)} to dump.rdb and ends.`, "good");
      }
      const why = a.how === "crash" ? "The process is gone at once. Redis could do nothing." : a.how === "nosave" ? "SHUTDOWN NOSAVE: Redis ends without saving." : "Redis ends. There is no rule for snapshots, so it doesn't save.";
      return say({ ...off, lost: s.lost + gone }, `${why} ${gone ? `${visits(gone)} lost.` : "Nothing new was lost."}`, gone ? "bad" : "info");
    }
  }
}
