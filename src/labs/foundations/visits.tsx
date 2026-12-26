"use client";
import { useReducer, useState } from "react";
import { Btn, LabFrame, Log, Range, Seg, Stats } from "@/components/ui";
import { fmtBytes } from "@/engine/sizes";
import { initVisits, nextMove, VISIT_BYTES, visitsReducer, type Design, type Who } from "@/sims/visits";
import { plural } from "@/lib/words";

const DESIGNS: [Design, string][] = [["opaque", "Read the whole list, then write it back"], ["checked", "The same, but check for changes first"], ["list", "A Redis list"]];
const CODE: Record<Design, string> = {
  opaque: "GET visits, add the new visit on your server, SET visits",
  checked: "GETS visits, add the new visit, CAS visits (saved only if nobody else changed it)",
  list: 'LPUSH visits "/pricing", LTRIM visits 0 KEEP-1',
};

const count = (n: number) => `${n} visit${n === 1 ? "" : "s"}`;

export function VisitsLab() {
  const [s, go] = useReducer(visitsReducer, undefined, () => initVisits());
  const [seed, setSeed] = useState(1);
  const servers: Who[] = ["A", "B"];
  return (
    <LabFrame id="visits" onReset={() => go({ type: "reset" })}>
      <Seg label="How the visit is saved" value={s.design} options={DESIGNS} onChange={(design) => go({ type: "design", design })} />
      <p className="wire" style={{ margin: 0 }}>
        {CODE[s.design].replace("KEEP-1", String(s.keep - 1))}
      </p>
      <Range label="Visits to keep" value={s.keep} min={5} max={1000} step={5} onChange={(keep) => go({ type: "keep", keep })} />
      <div className="cols2">
        {servers.map((w) => (
          <div key={w} className="node caller">
            <header>
              <b>Server {w}</b>
              <span className="muted small">{s.who[w].copy ? `has a copy with ${count(s.who[w].copy.length)}` : "has no copy"}</span>
            </header>
            <Btn kind={s.who[w].copy ? "primary" : ""} onClick={() => go({ type: "step", who: w })}>
              Server {w}: {nextMove(s, w)}
            </Btn>
          </div>
        ))}
      </div>
      <div className="node">
        <header>
          <b>The saved list</b>
          <span className="muted small">
            {s.stored.length} of at most {plural(s.keep, "visit")}
          </span>
        </header>
        <div className="chips">
          {s.stored.slice(0, 24).map((v) => (
            <span key={v} className="chip mem">
              {v}
            </span>
          ))}
          {s.stored.length > 24 && <span className="muted small">and {s.stored.length - 24} older</span>}
          {!s.stored.length && <span className="muted small">empty</span>}
        </div>
      </div>
      <div className="row">
        <Btn onClick={() => (go({ type: "crowd", seed }), setSeed(seed + 1))}>Record 100 visits at once</Btn>
        <span className="muted small">Both servers save visits at the same time, in a random order.</span>
      </div>
      <Stats
        items={[
          ["Visits saved", s.recorded],
          ["Visits lost", s.missing.length, s.missing.length ? "bad" : undefined],
          ["Refused, had to start again", s.retries, s.retries ? "bad" : undefined],
          ["Messages there and back", s.trips],
          ["Data sent", fmtBytes(s.bytes)],
        ]}
      />
      <p className="small muted" style={{ margin: 0 }}>
        {s.recorded ? `One visit is ${VISIT_BYTES} bytes. To save one, ${fmtBytes(Math.round(s.bytes / s.recorded))} went over the network on average.` : "Press a server button to save the first visit."}
      </p>
      <Log entries={s.log.slice(-40)} />
    </LabFrame>
  );
}
