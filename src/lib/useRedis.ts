"use client";
import { useCallback, useState } from "react";
import { MiniRedis, type ExecResult } from "@/engine/redis";

export interface RedisHandle {
  redis: MiniRedis;
  /** Changes after every command, so views that read `redis` render again. */
  version: number;
  last: ExecResult | null;
  history: string[];
  run: (line: string) => ExecResult;
  reset: () => void;
  /** Moves the simulated clock forward. */
  skip: (ms: number) => void;
}

function boot(setup: string[], config: Record<string, string> | undefined, clock: { offset: number }): MiniRedis {
  clock.offset = 0;
  const r = new MiniRedis({ config, now: () => Date.now() + clock.offset });
  for (const l of setup) r.exec(l);
  return r;
}

export function useRedis(setup: string[] = [], config?: Record<string, string>): RedisHandle {
  const [clock] = useState(() => ({ offset: 0 }));
  const [s, setS] = useState<{ redis: MiniRedis; version: number; last: ExecResult | null; history: string[] }>(() => ({
    redis: boot(setup, config, clock),
    version: 0,
    last: null,
    history: [],
  }));
  const { redis } = s;
  const run = useCallback(
    (line: string) => {
      const last = redis.exec(line);
      setS((x) => ({ ...x, version: x.version + 1, last, history: [...x.history, line.trim()] }));
      return last;
    },
    [redis],
  );
  const reset = () => setS((x) => ({ redis: boot(setup, config, clock), version: x.version + 1, last: null, history: [] }));
  const skip = (ms: number) => {
    advance(clock, ms);
    setS((x) => ({ ...x, version: x.version + 1 }));
  };
  return { ...s, run, reset, skip };
}
function advance(c: { offset: number }, ms: number) {
  c.offset += ms;
}

/** Quotes a value for a command line. */
export const q = (s: string) => `"${s.replace(/(["\\])/g, "\\$1")}"`;
