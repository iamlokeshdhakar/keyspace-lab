/**
 * A benchmark, calculated: some connections, one main thread, one network line.
 * Each connection sends a batch, waits for the answers and sends the next batch, like
 * redis-benchmark. The costs come from measurements on Redis 7.0.15 (see docs/ACCURACY.md).
 * Nothing here is a measurement itself. The same settings always give the same result.
 */
import { makeRng } from "@/engine/util";
import { pct } from "./workload";

/** Reading and answering one batch, in microseconds. */
export const IO_US = 6.5;
/** Copying one KB of a value, in microseconds. */
export const COPY_US = 0.15;
export interface BenchCmd { name: string; us: number; /** Fixed size of the answer; without it, the value size counts. */ reply?: number; up?: boolean }
export const BENCH_CMDS: Record<string, BenchCmd> = {
  get: { name: "GET", us: 0.2 },
  set: { name: "SET", us: 0.5, up: true },
  zadd: { name: "ZADD", us: 0.5, reply: 4 },
  zrange: { name: "ZRANGE, 100 members", us: 4.4, reply: 1500 },
  hgetall: { name: "HGETALL, 1,000 fields", us: 94, reply: 20000 },
};
export interface BenchParams { clients: number; commands: number; pipeline: number; bytes: number; cmd: keyof typeof BENCH_CMDS & string; rttUs: number; mbit: number; cpu: number }
export const BENCH_DEFAULT: BenchParams = { clients: 1, commands: 100000, pipeline: 1, bytes: 100, cmd: "get", rttUs: 200, mbit: 1000, cpu: 1 };
export interface BenchResult { perSec: number; avg: number; p50: number; p95: number; p99: number; seconds: number; thread: number; line: number; most: number; limit: "thread" | "line" | "way" }

export function runBench(p: BenchParams): BenchResult {
  const c = BENCH_CMDS[p.cmd];
  const kb = c.reply === undefined ? p.bytes / 1000 : 0;
  const work = (IO_US + p.pipeline * (c.us + kb * COPY_US)) / p.cpu;
  // The busier direction of the line counts: about 40 bytes for the command and its frame.
  const wire = (p.pipeline * (40 + (c.reply ?? p.bytes)) * 8) / p.mbit;
  const rng = makeRng(11);
  const spread = () => 0.9 - 0.1 * Math.log(1 - rng());
  const half = p.rttUs / 2;
  const trips = Math.min(12000, Math.max(200, Math.ceil(p.commands / p.pipeline)));
  const at = Array.from({ length: p.clients }, () => half * spread());
  const sent = at.map(() => 0);
  const lat: number[] = [];
  let thread = 0;
  let line = 0;
  let end = 0;
  let busy = 0;
  let full = 0;
  for (let n = 0; n < trips; n++) {
    let i = 0;
    for (let k = 1; k < at.length; k++) if (at[k] < at[i]) i = k;
    const w = work * spread();
    thread = Math.max(thread, at[i]) + w;
    busy += w;
    line = Math.max(line, thread) + wire;
    full += wire;
    const back = line + half * spread();
    lat.push(back - sent[i]);
    end = Math.max(end, back);
    sent[i] = back;
    at[i] = back + half * spread();
  }
  lat.sort((a, b) => a - b);
  const perSec = (trips * p.pipeline * 1e6) / end;
  const u = busy / end;
  const l = full / end;
  return {
    perSec, avg: lat.reduce((a, b) => a + b, 0) / lat.length, p50: pct(lat, 50), p95: pct(lat, 95), p99: pct(lat, 99),
    seconds: p.commands / perSec, thread: Math.min(1, u), line: Math.min(1, l),
    most: Math.min(1e6 / work, 1e6 / wire) * p.pipeline,
    limit: Math.max(u, l) < 0.85 ? "way" : l > u ? "line" : "thread",
  };
}
