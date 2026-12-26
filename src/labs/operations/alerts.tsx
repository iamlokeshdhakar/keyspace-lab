"use client";
import { useState } from "react";
import { LabFrame, Range, Seg, Stats } from "@/components/ui";
import { clock, evaluate, METRICS, SAMPLES, STEP_MIN, type Rule } from "@/sims/alerts";
import { plural } from "@/lib/words";

const W = 720;
const H = 200;
const fresh = () => Object.fromEntries(METRICS.map((m) => [m.id, { threshold: m.start, hold: 0 }])) as Record<string, Rule>;
export function AlertsLab() {
  const [id, setId] = useState<string>("memory");
  const [rules, setRules] = useState(fresh);
  const m = METRICS.find((x) => x.id === id) ?? METRICS[0];
  const rule = rules[m.id];
  const s = evaluate(m, rule);
  const set = (r: Partial<Rule>) => setRules({ ...rules, [m.id]: { ...rule, ...r } });
  const x = (i: number) => (i / SAMPLES) * W;
  const y = (v: number) => H - (Math.min(v, m.max) / m.max) * H;
  const hit = s.caught[0];
  const nights = METRICS.reduce((n, k) => n + evaluate(k, rules[k.id]).falseAlarms, 0);
  const verdict = !hit ? "There was no alarm for the real problem. Your users will call you." : hit.beforeHarm >= 10 ? `The alarm came at ${clock(hit.firedAt)}, ${hit.beforeHarm} minutes before users noticed.` : hit.beforeHarm >= 0 ? `The alarm came at ${clock(hit.firedAt)}, only ${hit.beforeHarm} minutes before users noticed. That is too late to do something.` : `The alarm came at ${clock(hit.firedAt)}, ${-hit.beforeHarm} minutes after users noticed.`;
  return (
    <LabFrame id="operations" title="Should this wake somebody?" onReset={() => (setRules(fresh()), setId("memory"))}>
      <Seg label="What we watch" value={id} options={METRICS.map((k) => [k.id, k.name] as const)} onChange={setId} />
      <p style={{ margin: 0 }}>
        {m.story} <span className="muted small">{m.field}.</span>
      </p>
      <div className="row">
        <Range label="Alarm from" value={rule.threshold} min={m.step} max={m.max} step={m.step} unit={m.unit} onChange={(threshold) => set({ threshold })} />
        <Range label="For at least" value={rule.hold} min={0} max={60} step={STEP_MIN} unit=" min" onChange={(hold) => set({ hold })} />
      </div>
      <svg className="plot" viewBox={`0 0 ${W} ${H + 40}`} role="img" aria-label={`${m.name} over a day. ${plural(s.firings.length, "alarm")}, ${s.falseAlarms} of them for nothing.`}>
        {m.problems.map((p) => (
          <g key={p.from}>
            <rect x={x(p.from)} y={0} width={x(p.to - p.from)} height={H} fill="var(--panel-2)" />
            <line x1={x(p.harm)} x2={x(p.harm)} y1={0} y2={H} stroke="var(--fail)" strokeWidth={2} />
          </g>
        ))}
        <polyline points={m.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} fill="none" stroke="var(--server)" strokeWidth={2} />
        <line x1={0} x2={W} y1={y(rule.threshold)} y2={y(rule.threshold)} stroke="var(--ink)" strokeDasharray="6 5" />
        {s.firings.map((f) => (
          <rect key={f.from} x={x(f.from)} y={H + 4} width={Math.max(4, x(f.to - f.from))} height={10} fill={f.problem ? "var(--persist)" : "var(--fail)"} />
        ))}
        {[0, 6, 12, 18].map((h) => (
          <text key={h} x={x((h * 60) / STEP_MIN)} y={H + 34}>
            {h}:00
          </text>
        ))}
      </svg>
      <div className="legend" style={{ margin: 0 }}>
        <span>
          <i style={{ background: "var(--panel-2)" }} />
          the real problem
        </span>
        <span>
          <i style={{ background: "var(--fail)", width: 3 }} />
          users notice it
        </span>
        <span>
          <i style={{ background: "var(--persist)", height: 8 }} />
          alarm with a reason
        </span>
        <span>
          <i style={{ background: "var(--fail)", height: 8 }} />
          alarm for nothing
        </span>
      </div>
      <Stats
        items={[
          ["Alarms with a reason", s.firings.length - s.falseAlarms],
          ["False alarms", s.falseAlarms, s.falseAlarms ? "bad" : "good"],
          ["Time before users notice", hit ? `${hit.beforeHarm} min` : "none", hit && hit.beforeHarm >= 10 ? "good" : "bad"],
          ["False alarms, all three", nights, nights ? "bad" : "good"],
        ]}
      />
      <p style={{ margin: 0 }} aria-live="polite" className={`verdict ${hit && hit.beforeHarm >= 10 && !s.falseAlarms ? "ok" : "no"}`}>
        {verdict} {s.falseAlarms ? `${s.falseAlarms} false alarm${s.falseAlarms > 1 ? "s" : ""}: ${s.firings.filter((f) => !f.problem).slice(0, 5).map((f) => clock(f.from)).join(", ")}${s.falseAlarms > 5 ? " and more" : ""}.` : "No false alarms."}
      </p>
    </LabFrame>
  );
}
