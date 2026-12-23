"use client";
import { useState } from "react";
import { ScriptEngine, type ClusterView, type ScriptResult } from "@/engine/lua/script";
import { formatReply } from "@/engine/reply";
import { MiniRedis, type KV } from "@/engine/redis";
import { fromBytes, repr, splitArgs, toBytes } from "@/engine/util";

/** A fixed clock: 1 January 2026. Nothing expires while you read. */
const NOW = Date.UTC(2026, 0, 1);
function boot(setup: string[], maxSteps?: number): ScriptEngine {
  const redis = new MiniRedis({ now: () => NOW });
  for (const l of setup) redis.exec(l);
  return new ScriptEngine(redis, maxSteps);
}

export interface Bench {
  engine: ScriptEngine;
  keys: KV[];
  /** Runs a command. Text typed in the page is turned into bytes first. */
  call: (argv: string[]) => ScriptResult;
  configure: (o: { cluster?: ClusterView | null; replica?: boolean }) => void;
  /** Restarts the server with a snapshot of its data: keys and libraries survive, cached scripts don't. */
  restart: () => void;
  reset: () => void;
}
export function useBench(setup: string[], maxSteps?: number): Bench {
  const [box, setBox] = useState(() => ({ engine: boot(setup, maxSteps), version: 0 }));
  const { engine } = box;
  const again = () => setBox((b) => ({ ...b, version: b.version + 1 }));
  return {
    engine,
    keys: engine.keyspace(),
    call: (argv) => {
      const r = engine.call(argv.map(toBytes));
      again();
      return r;
    },
    configure: (o) => {
      engine.configure(o);
      again();
    },
    restart: () => {
      engine.restart();
      again();
    },
    reset: () => setBox((b) => ({ engine: boot(setup, maxSteps), version: b.version + 1 })),
  };
}
export const words = (s: string) => (splitArgs(s) ?? []).map(fromBytes);

export function value(kv: KV): string {
  const v = kv.value;
  if (v.type === "string") return fromBytes(v.s);
  return v.type;
}
export function Keys({ keys }: { keys: KV[] }) {
  return (
    <div className="panel">
      <h4>Keys now</h4>
      <div className="chips">
        {keys.map((k) => (
          <span key={k.key} className="chip">
            {fromBytes(k.key)} = {value(k)}
            {k.expireAt !== null ? " (expires)" : ""}
          </span>
        ))}
        {!keys.length && <span className="muted small">none</span>}
      </div>
    </div>
  );
}

const line = (argv: string[]) => argv.map((a, i) => (i && /[\s"]|^$/.test(a) ? repr(a) : fromBytes(a))).join(" ");
/** The reply, every redis.call behind it, and what goes to the AOF and the replicas. */
export function Outcome({ r }: { r: ScriptResult }) {
  const bad = r.reply.t === "error";
  return (
    <>
      <div className="wire" aria-live="polite" tabIndex={0} aria-label="Answer" style={{ whiteSpace: "pre-wrap", color: bad ? "var(--fail)" : undefined }}>
        {r.busy ? "No answer yet. The script is still running." : fromBytes(formatReply(r.reply))}
      </div>
      <div className="cols2">
        <div className="panel">
          <h4>What the script did</h4>
          <ol className="log">
            {r.calls.slice(0, 30).map((c, i) => (
              <li key={i}>
                <span className="at">{i + 1}</span>
                <span className={`mono small ${c.reply.t === "error" ? "bad" : ""}`}>
                  {line(c.argv)}: {fromBytes(formatReply(c.reply)).split("\n").join(" ")}
                </span>
              </li>
            ))}
            {!r.calls.length && <li className="muted small">Nothing.</li>}
          </ol>
        </div>
        <div className="panel">
          <h4>What the log and the replicas get</h4>
          <ol className="log">
            {r.effects.slice(0, 30).map((e, i) => (
              <li key={i}>
                <span className="at">{i + 1}</span>
                <span className="mono small">{line(e)}</span>
              </li>
            ))}
            {!r.effects.length && <li className="muted small">Nothing. No data has changed.</li>}
          </ol>
        </div>
      </div>
    </>
  );
}
