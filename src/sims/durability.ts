/**
 * The persistence chooser. Worst-case loss follows the write path of aof.c and the save rules
 * of rdb.c; the AOF rewrite trigger is auto-aof-rewrite-percentage 100 and min-size 64 MB.
 * The speeds are the reader's inputs. Their first values are close to what a Redis 7.0.15 test server reached.
 */
export type Option = "none" | "rdb" | "always" | "everysec" | "no" | "both";
export const OPTIONS: [Option, string][] = [
  ["none", "Nothing"],
  ["rdb", "Snapshots"],
  ["always", "Log, always"],
  ["everysec", "Log, everysec"],
  ["no", "Log, no"],
  ["both", "Snapshots and log, everysec"],
];

export interface DurInput {
  /** used_memory, in GB. */
  datasetGb: number;
  writesPerSec: number;
  /** Bytes one logged command takes in the AOF. */
  cmdBytes: number;
  /** Minutes between snapshots, as the save rules work out for this traffic. */
  saveEveryMin: number;
  /** What failure to plan for. */
  failure: "process" | "machine";
  /** Requirements. */
  maxLossSec: number;
  maxRestartSec: number;
  /** Assumptions the reader should measure. */
  rdbRatio: number;
  diskMBps: number;
  loadMBps: number;
  replayPerSec: number;
  forkMsPerGb: number;
}

export const DUR_DEFAULTS: DurInput = {
  datasetGb: 10, writesPerSec: 5000, cmdBytes: 80, saveEveryMin: 5, failure: "machine", maxLossSec: 2, maxRestartSec: 300,
  rdbRatio: 0.4, diskMBps: 40, loadMBps: 60, replayPerSec: 500000, forkMsPerGb: 10,
};

export interface DurResult {
  option: Option;
  /** Seconds of acknowledged writes a single failure can lose. Infinity: everything. */
  lossSec: number;
  restartSec: number;
  forksPerHour: number;
  forkPauseMs: number;
  /** Extra memory a fork can cost, in GB: pages written while the child runs. A model. */
  cowGb: number;
  diskGbPerHour: number;
  fails: string[];
}

const MIN_REWRITE_MB = 64;

export function evaluate(x: DurInput, option: Option): DurResult {
  const rdbMb = x.datasetGb * 1024 * x.rdbRatio;
  const saveSec = rdbMb / x.diskMBps;
  const aofMBps = (x.writesPerSec * x.cmdBytes) / 1e6;
  // A rewrite starts when the AOF is twice its base and above 64 MB, so the incremental part
  // can grow to the size of the base, or to 64 MB minus the base if that is larger.
  const incrMaxMb = Math.max(rdbMb, MIN_REWRITE_MB - rdbMb);
  const loadSec = rdbMb / x.loadMBps;
  const replaySec = (incrMaxMb * 1e6) / x.cmdBytes / x.replayPerSec;
  const rdbOn = option === "rdb" || option === "both";
  const aofOn = option === "always" || option === "everysec" || option === "no" || option === "both";
  // Redis counts the time from the end of the last save, so a long save makes the next one later.
  const snapshots = rdbOn ? 3600 / (x.saveEveryMin * 60 + saveSec) : 0;
  const rewrites = aofOn && aofMBps > 0 ? (aofMBps * 3600) / incrMaxMb : 0;
  const forksPerHour = snapshots + rewrites;
  // Each write dirties at most one 4 KB page while the child is writing.
  const cowGb = forksPerHour ? Math.min(x.datasetGb, (x.writesPerSec * saveSec * 4096) / 2 ** 30) : 0;

  let lossSec: number;
  if (option === "none") lossSec = Infinity;
  // The file shows the moment when the last good save began, and the save that was running does not count.
  else if (option === "rdb") lossSec = saveSec + x.saveEveryMin * 60 + saveSec;
  else if (option === "always") lossSec = 0;
  else if (x.failure === "process") lossSec = 0;
  else lossSec = option === "no" ? 30 : 2;

  const restartSec = option === "none" ? 0 : option === "rdb" ? loadSec : loadSec + replaySec;
  const diskGbPerHour = (snapshots * rdbMb + rewrites * rdbMb + (aofOn ? aofMBps * 3600 : 0)) / 1024;
  const fails: string[] = [];
  if (lossSec > x.maxLossSec) fails.push("loses too much");
  if (restartSec > x.maxRestartSec) fails.push("starts too slowly");
  return { option, lossSec, restartSec, forksPerHour, forkPauseMs: forksPerHour ? x.datasetGb * x.forkMsPerGb : 0, cowGb, diskGbPerHour, fails };
}

export const evaluateAll = (x: DurInput) => OPTIONS.map(([o]) => evaluate(x, o));

export function fmtSec(s: number): string {
  if (s === Infinity) return "everything";
  if (s === 0) return "nothing";
  if (s < 1) return `${Math.round(s * 1000)} ms`;
  if (s < 120) return `${Math.round(s)} seconds`;
  if (s < 7200) return `${Math.round(s / 60)} minutes`;
  return `${(s / 3600).toFixed(1)} hours`;
}

/** Four kinds of data to start from. */
export const STORIES: [string, string, Partial<DurInput>][] = [
  ["Carts in a shop", "10 GB, 5,000 changes a second. A power cut may cost two seconds, and Redis must be back in 5 minutes.", {}],
  ["A cache", "20 GB that can be made again. Losing an hour is fine, but the cache should not start empty.", { datasetGb: 20, writesPerSec: 2000, saveEveryMin: 30, maxLossSec: 3600, maxRestartSec: 600 }],
  ["Payments", "2 GB, 1,000 changes a second. No confirmed change may be lost.", { datasetGb: 2, writesPerSec: 1000, maxLossSec: 0 }],
  ["Big and busy", "100 GB, 50,000 changes a second. A power cut may cost two seconds, and Redis must be back in 5 minutes.", { datasetGb: 100, writesPerSec: 50000 }],
];
export const storyInput = (i: number): DurInput => ({ ...DUR_DEFAULTS, ...STORIES[i][2] });
