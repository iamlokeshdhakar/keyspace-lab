"use client";
import { useReducer } from "react";
import { Btn, LabFrame, Log, Stats } from "@/components/ui";
import { initWatch, NAMES, truth, watchReducer, WINDOW, zcount } from "@/sims/watching";

const STATE = { watching: ["watching", "ok"], left: ["left", ""], gone: ["battery empty", "bad"] } as const;

export function WatchingLab() {
  const [s, go] = useReducer(watchReducer, undefined, initWatch);
  const real = truth(s);
  const z = zcount(s);
  return (
    <LabFrame id="watching" title="Who is watching?" onReset={() => go({ type: "reset" })}>
      <div className="row">
        <Btn kind="primary" onClick={() => go({ type: "join" })} disabled={s.viewers.length >= NAMES.length}>
          Somebody opens the lesson
        </Btn>
        <Btn onClick={() => go({ type: "leave" })} disabled={!real}>
          Somebody closes the page
        </Btn>
        <Btn kind="danger" onClick={() => go({ type: "crash" })} disabled={!real}>
          A laptop runs out of battery
        </Btn>
        <Btn onClick={() => go({ type: "again" })} disabled={!real}>
          The first message comes twice
        </Btn>
        <Btn onClick={() => go({ type: "wait" })}>Wait 30 seconds</Btn>
        <Btn onClick={() => go({ type: "sweeper" })}>{s.sweeper ? "Stop the clean-up job" : "Start the clean-up job"}</Btn>
      </div>
      <Stats
        items={[
          ["Really watching", real],
          ["Counter: GET viewers:7", s.counter, s.counter === real ? "good" : "bad"],
          ["Sorted set: ZCOUNT of the last minute", z, z === real ? "good" : "bad"],
          ["Members in the sorted set", s.zset.length],
          ["Time", `${s.now} s`],
        ]}
      />
      <div className="cols2">
        <div className="panel">
          <h4>The people</h4>
          {s.viewers.length ? (
            <ul className="notes">
              {s.viewers.map((v) => (
                <li key={v.name}>
                  {v.name} <span className={`chip ${STATE[v.state][1]}`}>{STATE[v.state][0]}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Nobody yet.</p>
          )}
        </div>
        <div className="panel">
          <h4>watching:7, sorted by time</h4>
          {s.zset.length ? (
            <ul className="notes">
              {s.zset.map(([m, at]) => (
                <li key={m}>
                  <span className="mono">
                    {at} {m}
                  </span>
                  {at <= s.now - WINDOW ? <span className="muted"> older than a minute, not counted</span> : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Empty.</p>
          )}
        </div>
      </div>
      <Log entries={s.log} unit={(t) => `${t} s`} />
    </LabFrame>
  );
}
