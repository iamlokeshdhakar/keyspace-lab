"use client";
import { useReducer } from "react";
import { Btn, LabFrame, Log, Range, Stats } from "@/components/ui";
import { usePlay } from "@/lib/usePlay";
import { initMove, KEYS, moveReducer, type AtomicLane, type KeyLane, type MoveState } from "@/sims/slotmove";
import { plural } from "@/lib/words";

const ATOMIC_STEPS: [AtomicLane["phase"], string][] = [["snapshot", "Snapshot"], ["incremental", "New changes"], ["handoff", "Short pause"], ["done", "B has the slot"]];
const KEY_STEPS: [KeyLane["phase"], string][] = [["open", "Moving keys one by one"], ["done", "B has the slot"]];
const HALF: [string, string] = ["MIGRATING. It is still the owner.", "IMPORTING. It answers only after ASKING."];
const KEY_NOTES: Record<KeyLane["phase"], [string, string]> = { idle: ["Owner of the slot.", "Knows nothing yet."], open: HALF, stuck: HALF, done: ["No longer the owner.", "Owner of the slot."] };

function Store({ title, note, data, held }: { title: string; note: string; data: Record<string, number>; held?: boolean }) {
  const keys = KEYS.filter((k) => k in data);
  return (
    <div className="panel">
      <h4>{title}</h4>
      <p className="small muted" style={{ margin: "0 0 8px" }}>
        {note}
      </p>
      <div className="chips">
        {keys.map((k) => (
          <span key={k} className={`chip ${held ? "" : "server"}`}>
            {k.slice(4)}: v{data[k]}
          </span>
        ))}
        {!keys.length && <span className="muted small">no keys</span>}
      </div>
    </div>
  );
}

function Phases({ steps, now }: { steps: [string, string][]; now: string }) {
  return (
    <div className="flow" role="list" aria-label="Phases">
      {steps.map(([id, text]) => (
        <span key={id} role="listitem" className={`step ${id === now ? "on" : ""}`} aria-current={id === now ? "step" : undefined}>
          {text}
        </span>
      ))}
    </div>
  );
}

function Tally({ lane }: { lane: KeyLane | AtomicLane }) {
  const c = lane.counts;
  return (
    <Stats
      items={[
        ["Answered at once", c.direct],
        ["Answered with ASK", c.ask],
        ["Answered with MOVED", c.moved],
        ["Refused, TRYAGAIN", c.tryagain, c.tryagain ? "bad" : undefined],
        ["Changes that had to wait", c.waited + ("waiting" in lane ? lane.waiting.length : 0)],
        ["Longest wait", `${c.longestWait} step${c.longestWait === 1 ? "" : "s"}`],
      ]}
    />
  );
}

/** The failure version opens half way through a move. */
const begin = (variant: string): MoveState => (variant === "failure" ? moveReducer(moveReducer(initMove(), { type: "start" }), { type: "step", times: 5 }) : initMove());
export function SlotMigrationLab({ variant = "compare" }: { variant?: string }) {
  const [s, go] = useReducer(moveReducer, variant, begin);
  const [play, setPlay] = usePlay(() => go({ type: "step", times: 1 }), 500);
  const m = s.atomic;
  return (
    <LabFrame id="slot-migration" title={variant === "failure" ? "The connection breaks" : "The same slot, moved in two ways"} onReset={() => (setPlay(false), go({ type: "reset" }))}>
      <div className="row">
        <Btn kind="primary" onClick={() => go({ type: "start" })} disabled={s.key.phase !== "idle"}>
          Start both moves
        </Btn>
        <Btn onClick={() => go({ type: "step", times: 1 })}>Next step</Btn>
        <Btn onClick={() => go({ type: "step", times: 10 })}>10 steps</Btn>
        <Btn onClick={() => setPlay(!play)}>{play ? "Pause" : "Play"}</Btn>
        <Btn kind={s.link ? "danger" : ""} onClick={() => go({ type: "link" })}>
          {s.link ? "Break the connection of A and B" : "Repair the connection"}
        </Btn>
        {s.key.phase === "stuck" && (
          <Btn onClick={() => go({ type: "fix" })} disabled={!s.link}>
            redis-cli --cluster fix
          </Btn>
        )}
      </div>
      <div className="row">
        <Range label="Commands per step" value={s.rate} min={1} max={4} onChange={(rate) => go({ type: "set", p: { rate } })} />
        <Range label="Commands that change something" value={s.writes} min={0} max={100} step={10} unit="%" onChange={(writes) => go({ type: "set", p: { writes } })} />
        <Range label="Pause when B is this many changes behind" value={s.maxLag} min={0} max={12} onChange={(maxLag) => go({ type: "set", p: { maxLag } })} />
      </div>
      <div className="cols2">
        <div role="group" className="stack" aria-label="Key by key">
          <h4>Key by key</h4>
          <Phases steps={KEY_STEPS} now={s.key.phase} />
          <Store title="Server A" note={KEY_NOTES[s.key.phase][0]} data={s.key.a} />
          <Store title="Server B" note={KEY_NOTES[s.key.phase][1]} data={s.key.b} />
          {s.key.phase === "stuck" && (
            <p className="verdict no" style={{ margin: 0 }}>
              Half of the keys are here and half are there. It stays like this until somebody repairs it.
            </p>
          )}
          <Tally lane={s.key} />
        </div>
        <div role="group" className="stack" aria-label="In one go">
          <h4>In one go (atomic)</h4>
          <Phases steps={ATOMIC_STEPS} now={m.phase} />
          <Store title="Server A" note={m.phase === "done" ? "No longer the owner. Its copy is deleted." : m.phase === "handoff" ? "Owner. Changes wait, reads go on." : "Owner. It answers everything."} data={m.a} />
          <Store
            title="Server B"
            held={m.phase !== "done"}
            note={m.phase === "done" ? "Owner of the slot." : m.phase === "failed" ? "It has thrown its keys away. It will try again by itself." : m.phase === "idle" ? "Knows nothing yet." : `Clients can't see these keys. Still to come: ${plural(m.snapshot.length, "key")}, ${plural(m.stream.length, "newer change")}.`}
            data={m.b}
          />
          <Tally lane={m} />
        </div>
      </div>
      <p className="small muted" style={{ margin: 0 }} aria-live="polite">
        Step {s.step}. Each field is one key with the version of its value. {m.waiting.length ? `Changes that wait on A right now: ${m.waiting.length}.` : ""}
      </p>
      <Log entries={s.log} unit={(t) => `${t}`} />
    </LabFrame>
  );
}
