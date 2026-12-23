"use client";
import { useState } from "react";
import { Btn, LabFrame, Seg } from "@/components/ui";
import { eventById, EVENTS, PARTS, type PartId } from "@/sims/anatomy";

/** A map with three columns: who asks, who works, where data rests. */
const CELL: Record<PartId, string> = { clients: "1 / 1", main: "1 / 2 / 3 / 3", keyspace: "1 / 3", replicas: "2 / 1", io: "3 / 1", bio: "3 / 2", child: "2 / 3", files: "3 / 3" };

export function AnatomyLab() {
  const [event, setEvent] = useState("get");
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<PartId | null>(null);
  const e = eventById(event);
  const hop = e.hops[at];
  const nameOf = (id: PartId) => PARTS.find((p) => p.id === id)?.name ?? id;
  const part = PARTS.find((p) => p.id === picked);
  return (
    <LabFrame id="anatomy" onReset={() => (setEvent("get"), setAt(0), setPicked(null))}>
      <Seg label="What happens" value={event} options={EVENTS.map((x) => [x.id, x.name] as const)} onChange={(v) => (setEvent(v), setAt(0), setPicked(null))} />
      <div className="server-map">
        {PARTS.map((p) => {
          const role = hop.from === p.id ? "from" : hop.to === p.id ? "to" : "";
          return (
            <button key={p.id} type="button" className={`kcard part ${role}`} aria-pressed={picked === p.id} onClick={() => setPicked(picked === p.id ? null : p.id)} style={{ gridArea: CELL[p.id], borderTopColor: `var(--${p.role})` }}>
              <strong>{p.name}</strong>
              <span className="small">{role === "from" ? (hop.from === "bio" || hop.from === "child" ? "works" : "sends") : role === "to" ? "receives" : ""}</span>
            </button>
          );
        })}
      </div>
      <div className="panel" aria-live="polite">
        {part ? (
          <p style={{ margin: 0 }}>
            <strong>{part.name}.</strong> {part.text}
          </p>
        ) : (
          <>
            <h4>
              Step {at + 1} of {e.hops.length}: {nameOf(hop.from)} → {nameOf(hop.to)}
            </h4>
            <p>{hop.text}</p>
            <p className="small muted" style={{ margin: 0 }}>
              {hop.blocks ? "The main thread does this, so other commands wait." : "A helper does this. The main thread goes on with other commands."}
            </p>
            {at === e.hops.length - 1 && (
              <p style={{ margin: "14px 0 0" }}>
                <strong>{e.moral}</strong>
              </p>
            )}
            <p className="small muted" style={{ margin: "10px 0 0" }}>
              In the source code: <span className="mono">{hop.fn}()</span>
            </p>
          </>
        )}
      </div>
      <div className="row">
        <Btn onClick={() => (setAt(at - 1), setPicked(null))} disabled={at === 0}>
          Back
        </Btn>
        <Btn kind="primary" onClick={() => (setAt(at + 1), setPicked(null))} disabled={at === e.hops.length - 1}>
          Next step
        </Btn>
        <span className="muted small">Press a part of the picture to read what it is.</span>
      </div>
    </LabFrame>
  );
}
