"use client";
import { useReducer, useState } from "react";
import { Btn, LabFrame, Pick, Stats } from "@/components/ui";
import { CAUSES, DIAGS, FIXES, healthy, incidentReducer, initIncident, symptom, type CauseId, type FixId, type Health, type IncidentKind } from "@/sims/incident";

const KINDS: IncidentKind[] = ["bigkey", "hotkey", "connections", "overload", "mixed"];
const label = <T extends string>(xs: [T, string][], id: T) => xs.find((x) => x[0] === id)![1];
const fromLabel = <T extends string>(xs: [T, string][], text: string) => xs.find((x) => x[1] === text)![0];
const msText = (n: number) => (n >= 10 ? `${n.toFixed(0)} ms` : `${n.toFixed(2)} ms`);
const row = (h: Health): [string, string][] => [
  ["p99", msText(h.p99Ms)],
  ["p99.9", msText(h.p999Ms)],
  ["Requests without an answer, in a second", h.timeoutsPerSec.toLocaleString("en-US")],
  ["Refused connections in a second", h.rejectedPerSec.toLocaleString("en-US")],
];

export function IncidentLab({ variant = "" }: { variant?: string }) {
  const kind = (KINDS as string[]).includes(variant) ? (variant as IncidentKind) : "mixed";
  const [s, go] = useReducer(incidentReducer, kind, (k) => initIncident(k, 1));
  const [cause, setCause] = useState<CauseId>("fork");
  const [fix, setFix] = useState<FixId>("restart");
  const a = s.answer;
  return (
    <LabFrame id="incident" title={`Incident ${s.seed}`} onReset={() => go({ type: "reset" })}>
      <div className="panel" style={{ borderTop: 0, paddingTop: 0 }}>
        <h4>What people notice</h4>
        <p className="verdict no" style={{ margin: 0 }}>
          {symptom(s.world)}
        </p>
      </div>
      <div className="row" role="group" aria-label="Commands that you can run">
        {DIAGS.map(([id, text]) => (
          <Btn key={id} onClick={() => go({ type: "run", id })} disabled={!!a}>
            {text}
          </Btn>
        ))}
      </div>
      <Stats
        items={[
          ["Commands used", s.used.length, s.used.length > 5 ? "bad" : undefined],
          ["Time since the call", `${s.clock} s`],
        ]}
      />
      {s.used
        .slice()
        .reverse()
        .slice(0, 4)
        .map((u, i) => (
          <div key={s.used.length - i} className="wire" aria-live={i === 0 ? "polite" : undefined} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            <div className="muted">
              &gt; {label(DIAGS, u.id)} after {u.at} s
            </div>
            {u.out.join("\n")}
          </div>
        ))}
      {s.used.length > 4 && <p className="small muted" style={{ margin: 0 }}>{s.used.length === 5 ? "1 older answer is" : `${s.used.length - 4} older answers are`} hidden.</p>}
      <div className="row end">
        <Pick label="What is the cause?" size="grow" value={label(CAUSES, cause)} options={CAUSES.map((c) => c[1])} onChange={(v) => setCause(fromLabel(CAUSES, v))} />
        <Pick label="What do you do?" size="grow" value={label(FIXES, fix)} options={FIXES.map((f) => f[1])} onChange={(v) => setFix(fromLabel(FIXES, v))} />
        <Btn kind="primary" onClick={() => go({ type: "answer", cause, fix })} disabled={!!a}>
          Do it
        </Btn>
      </div>
      {a && (
        <div className="panel" aria-live="polite">
          <h4>{a.right ? "You found the cause." : `That was not the cause. It was this: ${label(CAUSES, s.world.cause)}.`}</h4>
          <p style={{ marginTop: 0 }}>{a.note}</p>
          <div className="scroll" tabIndex={0} aria-label="Before and after">
            <table>
              <thead>
                <tr>
                  <th>Number</th>
                  <th>Before</th>
                  <th>After</th>
                </tr>
              </thead>
              <tbody>
                {row(a.before).map(([k, v], i) => (
                  <tr key={k}>
                    <td>{k}</td>
                    <td>{v}</td>
                    <td>{row(a.after)[i][1]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={`verdict ${healthy(a.after) && a.after.minutesToLimit === null ? "ok" : "no"}`}>
            {healthy(a.after)
              ? a.after.minutesToLimit !== null
                ? `Better for now. But the program still forgets connections, and in about ${a.after.minutesToLimit} minutes the limit is reached again.`
                : `Fixed. You needed ${s.used.length} command${s.used.length === 1 ? "" : "s"}.`
              : "People still notice it."}
          </p>
          <Btn onClick={() => go({ type: "next" })}>Next incident</Btn>
        </div>
      )}
    </LabFrame>
  );
}
