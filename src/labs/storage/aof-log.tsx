"use client";
import { useReducer, useState } from "react";
import { Btn, LabFrame, Seg, Stats } from "@/components/ui";
import { repair, REPAIR_START, resp, SENT, type RepairAction, type RepairState, type Sent } from "@/sims/aoflog";

/** Send a command, and see what Redis writes to its log. */
export function AofLogLab() {
  const [log, setLog] = useState<string[]>([]);
  const [last, setLast] = useState<Sent | null>(null);
  const [form, setForm] = useState<"short" | "file">("short");
  const send = (c: Sent) => (setLast(c), c.log && setLog([...log, c.log].slice(-12)));
  const bytes = log.reduce((n, l) => n + resp(l).length, 0);
  return (
    <LabFrame id="aof" title="What goes into the log?" onReset={() => (setLog([]), setLast(null), setForm("short"))}>
      <p style={{ margin: 0 }}>Press a command to send it to Redis. Before that, city is Pune, colours is a set with red and blue, and price is 2.5.</p>
      <div className="presets" role="group" aria-label="Commands to send">
        {SENT.map((c) => (
          <button key={c.send} type="button" className="mono" onClick={() => send(c)}>
            {c.send}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="stack" style={{ gap: 6 }}>
        {last ? (
          <>
            <p style={{ margin: 0 }}>
              You sent <code>{last.send}</code>, and Redis answered <code>{last.answer}</code>. {last.log ? <>To the log it wrote <code>{last.log}</code>.</> : "To the log it wrote nothing."}
            </p>
            <p style={{ margin: 0 }}>{last.why}</p>
          </>
        ) : (
          <p className="muted" style={{ margin: 0 }}>Nothing sent yet.</p>
        )}
      </div>
      <Seg named label="Show the log" value={form} options={[["short", "One command in a line"], ["file", "As in the file"]]} onChange={setForm} />
      <pre className="log-file" tabIndex={0} aria-label="The log">
        {log.length ? log.map((l) => (form === "short" ? l : resp(l).replaceAll("\r\n", " "))).join("\n") : "(empty)"}
      </pre>
      {form === "file" && <p className="small muted" style={{ margin: 0 }}>In the file, there is a new line at each of these spaces. *3 means that three words follow, and $4 that the next word has 4 letters.</p>}
      <Stats items={[["Commands in the log", log.length], ["Size of the log", `${bytes} bytes`]]} />
    </LabFrame>
  );
}

const act = (s: RepairState, a: RepairAction | "reset") => (a === "reset" ? REPAIR_START : repair(s, a));
/** A damaged log: what a start does with it, and what a repair costs. */
export function AofRepairLab() {
  const [s, go] = useReducer(act, REPAIR_START);
  const lines = Array.from({ length: s.total }, (_, i) => (s.damage === "end" && i === s.total - 1 ? "INC" : s.damage === "middle" && i === s.good ? "%8#x!q" : "INCR views"));
  return (
    <LabFrame id="aof" title="A damaged log" onReset={() => go("reset")}>
      <p style={{ margin: 0 }}>Redis is stopped. Its log holds eight commands. Damage it, and then try to start Redis.</p>
      <div className="row">
        <Btn onClick={() => go("end")}>Power cut while writing</Btn>
        <Btn onClick={() => go("middle")}>Broken disk</Btn>
      </div>
      <div className="row">
        <Btn kind="primary" onClick={() => go("start")}>
          Start Redis
        </Btn>
        <Btn onClick={() => go("fix")}>Repair (redis-check-aof --fix)</Btn>
        <Btn onClick={() => go("setting")}>Set aof-load-truncated to {s.truncated ? "no" : "yes"}</Btn>
      </div>
      <pre className="log-file" tabIndex={0} aria-label="The log">
        {lines.map((l, i) => (
          <span key={i} className={s.damage !== "none" && i >= s.good ? (i === s.good ? "is-bad" : "muted") : ""}>
            {i + 1}: {l}
            {"\n"}
          </span>
        ))}
      </pre>
      <p style={{ margin: 0 }} className={/did not start/.test(s.text) ? "verdict no" : ""} aria-live="polite">
        {s.text}
      </p>
      <Stats items={[["Value of views after the start", s.views ?? "not started"], ["Commands in the log", s.total], ["Setting aof-load-truncated", s.truncated ? "yes" : "no"]]} />
    </LabFrame>
  );
}
