"use client";
import { useState } from "react";
import { MiniRedis, type ExecResult, type RedisOptions } from "@/engine/redis";

/** A simulator with a clock that moves only when a button says so. */
export class Bench {
  readonly redis: MiniRedis;
  last: ExecResult | null = null;
  private t = 0;
  constructor(setup: string[], opts: Omit<RedisOptions, "now">) {
    this.redis = new MiniRedis({ ...opts, now: () => this.t });
    for (const l of setup) this.redis.exec(l);
  }
  get now(): number {
    return this.t;
  }
  run(line: string): ExecResult {
    this.last = this.redis.exec(line);
    return this.last;
  }
  skip(ms: number): void {
    this.t += ms;
  }
}

export function useBench(setup: string[], opts: Omit<RedisOptions, "now"> = {}) {
  const [s, set] = useState(() => ({ bench: new Bench(setup, opts), v: 0 }));
  /** Runs something against the simulator, then renders again. */
  const act = <T,>(f: (b: Bench) => T): T => {
    const out = f(s.bench);
    set((x) => ({ ...x, v: x.v + 1 }));
    return out;
  };
  return {
    ...s,
    redis: s.bench.redis,
    last: s.bench.last,
    act,
    run: (line: string) => act((b) => b.run(line)),
    reset: () => set((x) => ({ bench: new Bench(setup, opts), v: x.v + 1 })),
  };
}
