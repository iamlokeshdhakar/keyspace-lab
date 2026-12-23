"use client";
import { useReducer, useState } from "react";
import { Btn, LabFrame, Log, Pick, Range, Seg, Stats } from "@/components/ui";
import { usePlay } from "@/lib/usePlay";
import { initWait, survivors, waitReducer, type Aof } from "@/sims/replwait";

const AOFS: [Aof, string][] = [["off", "none"], ["everysec", "everysec"], ["always", "always"]];

/** WAIT and WAITAOF against two replicas with link delays, then a failover. */
export function ReplWaitLab() {
  const [s, go] = useReducer(waitReducer, undefined, initWait);
  const [mode, setMode] = useState<"set" | "wait" | "waitaof">("wait");
  const [need, setNeed] = useState("1");
  const [local, setLocal] = useState("0");
  const [timeout, setTimeoutMs] = useState("1000");
  const [play, setPlay] = usePlay(() => go({ type: "tick" }), 300);
  const kept = survivors(s);
  const waiting = s.writes.filter((w) => w.reply === null).length;
  const label = mode === "set" ? "SET" : mode === "wait" ? `SET, then WAIT ${need} ${timeout}` : `SET, then WAITAOF ${local} ${need} ${timeout}`;
  return (
    <LabFrame id="replication" title="Wait for the replicas" onReset={() => (setPlay(false), go({ type: "reset" }))}>
      <div className="row end">
        <Seg named label="Command" value={mode} options={[["set", "SET"], ["wait", "SET + WAIT"], ["waitaof", "SET + WAITAOF"]]} onChange={setMode} />
        {mode !== "set" && <Pick label="How many replicas?" size="w-s" value={need} options={["1", "2"]} onChange={setNeed} />}
        {mode === "waitaof" && <Pick label="Also the primary?" size="w-s" value={local} options={["0", "1"]} onChange={setLocal} />}
        {mode !== "set" && <Pick label="Longest wait in ms" size="w-s" value={timeout} options={["100", "1000", "3000"]} onChange={setTimeoutMs} />}
        <Btn kind="primary" onClick={() => go({ type: "write", kind: mode, need: Number(need), local: mode === "waitaof" ? Number(local) : 0, timeoutMs: Number(timeout) })} disabled={!s.up}>
          {label}
        </Btn>
      </div>
      <div className="row">
        <Btn onClick={() => go({ type: "tick" })}>100 ms later</Btn>
        <Btn onClick={() => Array.from({ length: 10 }, () => go({ type: "tick" }))}>1 second later</Btn>
        <Btn onClick={() => setPlay(!play)}>{play ? "Pause" : "Play"}</Btn>
        <Btn kind="danger" onClick={() => go({ type: "crash" })} disabled={!s.up}>
          Crash the primary
        </Btn>
        <Btn onClick={() => go({ type: "promote" })} disabled={s.up || !!s.promoted}>
          Let a replica take over
        </Btn>
      </div>
      <div className="cols3">
        <div className={`node ${s.up ? "" : "down"}`}>
          <header>
            <b>primary</b>
            <span className={`tag ${s.up ? "" : "bad"}`}>{s.up ? "running" : "broken"}</span>
          </header>
          <dl>
            <dt>offset</dt>
            <dd>{s.offset}</dd>
            <dt>on its disk</dt>
            <dd>{s.aof === "off" ? "nothing" : `up to ${Math.max(0, s.fsynced)}`}</dd>
            <dt>clients waiting</dt>
            <dd>{waiting}</dd>
          </dl>
          <Seg named label="Log of the primary" value={s.aof} options={AOFS} onChange={(aof) => go({ type: "aof", aof })} />
        </div>
        {s.reps.map((r) => (
          <div key={r.id} className={`node ${r.up ? "rep" : "down"}`}>
            <header>
              <b>{r.id}</b>
              <span className={`tag ${!r.up ? "bad" : s.promoted === r.id ? "ok" : ""}`}>{!r.up ? "no power" : s.promoted === r.id ? "new primary" : "replica"}</span>
            </header>
            <dl>
              <dt>offset</dt>
              <dd>{r.up ? `${r.offset}${s.up && s.offset > r.offset ? ` (${s.offset - r.offset} behind)` : ""}` : "lost"}</dd>
              <dt>on disk</dt>
              <dd>{r.aof === "off" ? "nothing" : `up to ${Math.max(0, r.fsynced)}`}</dd>
              <dt>last report</dt>
              <dd>
                memory {s.ackOff[r.id]}, disk {s.aofOff[r.id]}
              </dd>
            </dl>
            <Range label={`Way to ${r.id}`} value={r.delay} min={1} max={10} unit="00 ms" onChange={(delay) => go({ type: "delay", id: r.id, delay })} />
            <Seg named label={`Log of ${r.id}`} value={r.aof} options={AOFS} onChange={(aof) => go({ type: "repAof", id: r.id, aof })} />
            <div className="row" style={{ marginTop: 8 }}>
              {r.up ? (
                <Btn kind="danger" onClick={() => go({ type: "powercut", id: r.id })}>
                  Cut the power of {r.id}
                </Btn>
              ) : (
                <Btn onClick={() => go({ type: "restart", id: r.id })}>Start {r.id} again</Btn>
              )}
            </div>
          </div>
        ))}
      </div>
      <Stats
        items={[
          ["Clock", `${s.t * 100} ms`],
          ["Changes with an answer", s.writes.filter((w) => w.reply !== null).length],
          ["Answered, but lost", s.promoted ? kept.filter((k) => !k.kept && !k.w.reply?.startsWith("(error)")).length : "not known yet", kept.some((k) => !k.kept) ? "bad" : undefined],
        ]}
      />
      {s.writes.length > 0 && (
        <div className="scroll fits" tabIndex={0} aria-label="Changes and their answers">
          <table>
            <thead>
              <tr>
                <th>Change</th>
                <th>Offset</th>
                <th>Answer to the client</th>
                <th>At the end</th>
              </tr>
            </thead>
            <tbody>
              {s.writes.slice(-8).map((w) => {
                const k = kept.find((x) => x.w.id === w.id);
                return (
                  <tr key={w.id}>
                    <td>
                      {w.id}: {w.kind === "set" ? "SET" : w.kind === "wait" ? `WAIT ${w.need}` : `WAITAOF ${w.local} ${w.need}`}
                    </td>
                    <td>{w.off}</td>
                    <td className="mono">{w.reply ?? "waiting"}</td>
                    <td className={k ? (k.kept ? "is-good" : "is-bad") : ""}>{k ? (k.kept ? "kept" : "lost") : "open"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Log entries={s.log} unit={(t) => `${t * 100} ms`} />
    </LabFrame>
  );
}
