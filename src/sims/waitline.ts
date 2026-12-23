/**
 * One main thread, a line of commands, and one long job.
 * Every 2 ms another client sends a GET. Commands run in the order in which they arrive, as in
 * call() and aeProcessEvents(). The times of the long jobs were measured on Redis 7.0.15 with a
 * million keys, or a set with a million members.
 */
export type JobId = "keys" | "scan" | "del" | "unlink" | "script" | "scripts";
export interface Job { cmd: string; pieces: number; ms: number; bgMs?: number }
export const JOBS: Record<JobId, Job> = {
  keys: { cmd: "KEYS invoice:*", pieces: 1, ms: 73 },
  scan: { cmd: "SCAN ... COUNT 1000", pieces: 1000, ms: 0.5 },
  del: { cmd: "DEL big", pieces: 1, ms: 160 },
  unlink: { cmd: "UNLINK big", pieces: 1, ms: 0.1, bgMs: 160 },
  script: { cmd: "one script, 1,000,000 keys", pieces: 1, ms: 1960 },
  scripts: { cmd: "a script for 1,000 keys", pieces: 1000, ms: 1.3 },
};
export const GET_EVERY = 2;
export const GET_MS = 0.01;
/** The way of the client of the long job: answer back, next step there. */
export const TRIP_MS = 0.2;

interface Cmd { who: string; job?: JobId; at: number; ms: number }
export interface LineState {
  t: number;
  nextGet: number;
  sent: number;
  queue: Cmd[];
  run: (Cmd & { end: number }) | null;
  /** The next step of a job in many steps is on its way. */
  next: { job: JobId; at: number } | null;
  /** Steps of the long job that are still to do, this one included. */
  left: number;
  job: { id: JobId; start: number; end: number | null } | null;
  bgEnd: number;
  answered: number;
  worst: number;
  slow: number;
  last: { who: string; ms: number }[];
}
export const initLine = (): LineState => ({ t: 0, nextGet: 1, sent: 0, queue: [], run: null, next: null, left: 0, job: null, bgEnd: 0, answered: 0, worst: 0, slow: 0, last: [] });
export const busyWithJob = (s: LineState) => !!s.job && s.job.end === null;

/** The client sends the long job, or its first step. */
export function send(s: LineState, id: JobId): LineState {
  if (busyWithJob(s) || s.bgEnd > s.t) return s;
  return { ...s, job: { id, start: s.t, end: null }, left: JOBS[id].pieces, queue: [...s.queue, { who: "job", job: id, at: s.t, ms: JOBS[id].ms }], worst: 0, slow: 0, answered: 0, last: [] };
}

export function advance(state: LineState, dt: number): LineState {
  const s = { ...state, queue: [...state.queue], last: [...state.last] };
  const end = s.t + dt;
  for (;;) {
    if (!s.run && s.queue.length) {
      const c = s.queue.shift()!;
      s.run = { ...c, end: s.t + c.ms };
    }
    const at = Math.min(s.run?.end ?? Infinity, s.nextGet, s.next?.at ?? Infinity);
    if (at > end + 1e-9) break;
    s.t = Math.max(s.t, at);
    if (s.run && s.run.end <= at) {
      const r = s.run;
      s.run = null;
      if (r.job) {
        s.left--;
        if (s.left > 0) s.next = { job: r.job, at: s.t + TRIP_MS };
        else s.job = { ...s.job!, end: s.t };
        if (JOBS[r.job].bgMs) s.bgEnd = s.t + JOBS[r.job].bgMs!;
      } else {
        const ms = s.t - r.at;
        s.answered++;
        s.worst = Math.max(s.worst, ms);
        if (ms > 5) s.slow++;
        s.last = [...s.last, { who: r.who, ms }].slice(-10);
      }
    } else if (s.nextGet <= at) {
      s.sent++;
      s.queue.push({ who: `client ${((s.sent - 1) % 50) + 1}`, at: s.nextGet, ms: GET_MS });
      s.nextGet += GET_EVERY;
    } else if (s.next) {
      s.queue.push({ who: "job", job: s.next.job, at: s.t, ms: JOBS[s.next.job].ms });
      s.next = null;
    }
  }
  return { ...s, t: end };
}
