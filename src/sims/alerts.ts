/**
 * One day of three metrics, a sample every five minutes, and an alert rule that is run over them.
 * The numbers are invented, with a fixed seed. The rule works as in common tools: it
 * fires when the value has been at or above the limit for the whole waiting time.
 */
import { makeRng } from "@/engine/util";

export const STEP_MIN = 5;
export const SAMPLES = (24 * 60) / STEP_MIN;
const at = (h: number, m = 0) => (h * 60 + m) / STEP_MIN;

export interface Problem {
  what: string;
  /** Samples: when it begins, when users feel it, when it is over. */
  from: number;
  harm: number;
  to: number;
}
export interface Metric {
  id: "memory" | "lag" | "p99";
  name: string;
  /** Where the number comes from. */
  field: string;
  unit: string;
  max: number;
  step: number;
  /** A threshold that looks sensible at first. */
  start: number;
  story: string;
  values: number[];
  problems: Problem[];
}
export interface Rule {
  threshold: number;
  /** Minutes that the value has to stay up before the alert fires. */
  hold: number;
}
export interface Firing {
  from: number;
  to: number;
  problem: Problem | null;
}
export interface Score {
  firings: Firing[];
  falseAlarms: number;
  caught: { problem: Problem; firedAt: number; beforeHarm: number }[];
  missed: Problem[];
}

const series = (seed: number, f: (i: number, r: () => number) => number) => {
  const r = makeRng(seed);
  return Array.from({ length: SAMPLES }, (_, i) => Math.round(f(i, r) * 10) / 10);
};
const between = (i: number, a: number, b: number) => i >= a && i < b;

export const METRICS: Metric[] = [
  {
    id: "memory",
    name: "Memory",
    field: "used_memory / maxmemory, INFO memory",
    unit: "%",
    max: 100,
    step: 1,
    start: 80,
    story: "At 2:00 a job of every night loads its data for 45 minutes. That is normal. At 14:00 somebody installs a new version that forgets to give keys an end. At 19:00 the memory is full, and writes fail.",
    problems: [{ what: "Keys without an end fill the memory", from: at(14), harm: at(19), to: at(21) }],
    values: series(3, (i, r) => {
      const base = 62 + 5 * Math.sin(((i - at(9)) / SAMPLES) * 2 * Math.PI) + r() * 1.5;
      if (between(i, at(2), at(2, 45))) return base + 24;
      if (between(i, at(14), at(19))) return Math.min(100, base + ((i - at(14)) / (at(19) - at(14))) * 37);
      if (between(i, at(19), at(21))) return 100;
      return base;
    }),
  },
  {
    id: "lag",
    name: "Replica lag",
    field: "seconds behind, calculated from the offsets in INFO replication",
    unit: " s",
    max: 120,
    step: 1,
    start: 2,
    story: "Four times a day the network is slow for some minutes and gets better by itself. At 9:30 the replica stops for good. From 10:00 on, you would lose too much if the primary fails.",
    problems: [{ what: "The replica no longer follows", from: at(9, 30), harm: at(10), to: at(11) }],
    values: series(8, (i, r) => {
      for (const [h, m] of [[1, 20], [6, 40], [15, 10], [22, 0]]) if (between(i, at(h, m), at(h, m + 10))) return 14 + r() * 20;
      if (between(i, at(9, 30), at(11))) return Math.min(120, (i - at(9, 30) + 1) * 9);
      return r() * 0.6;
    }),
  },
  {
    id: "p99",
    name: "Slow answers (p99)",
    field: "measured in the application, for each command",
    unit: " ms",
    max: 40,
    step: 0.5,
    start: 5,
    story: "Now and then, one single value is high. The job at 2:00 makes everything slower, but no users are there. At 16:00 somebody puts KEYS into a page that everybody opens.",
    problems: [{ what: "KEYS runs on every page view", from: at(16), harm: at(16, 20), to: at(17, 10) }],
    values: series(21, (i, r) => {
      if ([31, 88, 120, 171, 233, 260].includes(i)) return 18 + r() * 18;
      if (between(i, at(2), at(2, 45))) return 6.5 + r() * 1.5;
      if (between(i, at(16), at(17, 10))) return 13 + r() * 7;
      return 1.5 + r() * 1.6;
    }),
  },
];

export function evaluate(m: Metric, rule: Rule): Score {
  const need = Math.floor(rule.hold / STEP_MIN) + 1;
  const firings: Firing[] = [];
  let up = 0;
  m.values.forEach((v, i) => {
    up = v >= rule.threshold ? up + 1 : 0;
    if (up === need) firings.push({ from: i, to: i + 1, problem: m.problems.find((p) => i >= p.from && i < p.to) ?? null });
    else if (up > need) firings[firings.length - 1].to = i + 1;
  });
  const caught = m.problems.flatMap((problem) => {
    const f = firings.find((x) => x.problem === problem);
    return f ? [{ problem, firedAt: f.from, beforeHarm: (problem.harm - f.from) * STEP_MIN }] : [];
  });
  return { firings, falseAlarms: firings.filter((f) => !f.problem).length, caught, missed: m.problems.filter((p) => !caught.some((c) => c.problem === p)) };
}
export const clock = (i: number) => `${Math.floor((i * STEP_MIN) / 60)}:${String((i * STEP_MIN) % 60).padStart(2, "0")}`;
