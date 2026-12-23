"use client";
import { useReducer } from "react";
import { Btn, LabFrame, Log, Seg, Stats } from "@/components/ui";
import { life, newLife, READY, STAGES } from "@/sims/lifecycle";

export function LifecycleLab() {
  const [s, act] = useReducer(life, null, newLife);
  const ready = s.stage === READY;
  const last = s.log.at(-1);
  return (
    <LabFrame id="lifecycle" onReset={() => act({ type: "reset" })}>
      <div className="flow" role="group" aria-label="The start of the server">
        {STAGES.map((name, i) => (
          <span key={name} className={`step ${i === s.stage ? "on" : ""}`} aria-current={i === s.stage ? "step" : undefined}>
            {name}
          </span>
        ))}
      </div>
      <p style={{ margin: 0 }} aria-live="polite">
        {last ? <strong>{last.text}</strong> : "The server is off. Press the button to start it."}
      </p>
      <div className="row">
        <Btn kind="primary" disabled={ready} onClick={() => act({ type: "next" })}>
          Next step of the start
        </Btn>
        <Btn onClick={() => act({ type: "ping" })}>Ask PING</Btn>
        <Btn onClick={() => act({ type: "visit" })}>Add a visit (INCR visits)</Btn>
      </div>
      <Stats
        items={[
          ["Visits in memory", s.memory],
          ["Visits in dump.rdb", s.file ?? "no file"],
          ["Visits lost", s.lost, s.lost ? "bad" : "good"],
        ]}
      />
      <div className="row" role="group" aria-label="Stop the server">
        <Btn disabled={!s.stage} onClick={() => act({ type: "stop", how: "shutdown" })}>
          SHUTDOWN
        </Btn>
        <Btn disabled={!s.stage} onClick={() => act({ type: "stop", how: "sigterm" })}>
          docker stop
        </Btn>
        <Btn disabled={!s.stage} onClick={() => act({ type: "stop", how: "nosave" })}>
          SHUTDOWN NOSAVE
        </Btn>
        <Btn kind="danger" disabled={!s.stage} onClick={() => act({ type: "stop", how: "crash" })}>
          Cut the power
        </Btn>
      </div>
      <Seg label="Setting for snapshots" value={s.snapshots ? "on" : "off"} onChange={(v) => act({ type: "snapshots", on: v === "on" })} options={[["on", "Normal rules for snapshots"], ["off", "No snapshots"]]} />
      <Log entries={s.log} />
    </LabFrame>
  );
}
