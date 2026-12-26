"use client";
import { useMemo, useState } from "react";
import { CommandText } from "@/components/Terminal";
import { Btn, LabFrame, Seg, Stats } from "@/components/ui";
import { fmtBytes } from "@/engine/sizes";
import { CASES, measure, type Exchange } from "@/sims/models";

const n = (x: number) => x.toLocaleString("en-US");
const START: Record<string, string> = { design: "feed" };

function Talk({ title, x, gap }: { title: string; x: Exchange; gap?: string }) {
  return (
    <div className="stack">
      <h4 style={{ fontSize: 15 }}>{title}</h4>
      <div className="wire">
        {x.shown.map((s, i) => (
          <div key={i}>
            <div>
              <span className="muted">&gt; </span>
              <CommandText line={s.line.length > 220 ? `${s.line.slice(0, 220)}…` : s.line} />
            </div>
            <div style={{ whiteSpace: "pre-wrap" }}>{s.reply.length > 260 ? `${s.reply.slice(0, 260)}…` : s.reply}</div>
          </div>
        ))}
      </div>
      {gap && <p className="small" style={{ margin: 0 }}>{gap}</p>}
    </div>
  );
}

export function ModelLab({ variant = "" }: { variant?: string }) {
  const first = START[variant] ?? "profile";
  const [caseId, setCase] = useState(first);
  const [step, setStep] = useState("1");
  const [picked, setPicked] = useState("");
  const [guess, setGuess] = useState<string | null>(null);
  const c = CASES.find((x) => x.id === caseId) ?? CASES[0];
  const size = c.sizes[Number(step)];
  const rows = useMemo(() => c.models.map((m) => ({ m, x: measure(m, size) })), [c, size]);
  const cur = rows.find((r) => r.m.id === picked) ?? rows[0];
  const most = Math.max(...rows.map((r) => r.x.memory));
  const least = Math.min(...rows.map((r) => r.x.memory));
  const open = guess !== null;
  const right = rows.find((r) => r.m.id === guess)?.x.memory === least;
  const restart = () => setGuess(null);
  return (
    <LabFrame id="model" onReset={() => (setCase(first), setStep("1"), setPicked(""), setGuess(null))}>
      <Seg named label="What to store" value={caseId} options={CASES.map((x) => [x.id, x.name] as const)} onChange={(id) => (setCase(id), setPicked(""), restart())} />
      <Seg named label="How many" value={step} options={c.sizes.map((s, i) => [String(i), `${n(s)} ${c.unit}`] as const)} onChange={(s) => (setStep(s), restart())} />
      <div>
        <h4 style={{ fontSize: 15, marginBottom: 8 }}>{open ? "Memory that Redis needs" : "What do you think: which way needs the least memory?"}</h4>
        {open ? (
          <div className="bars">
            {rows.map(({ m, x }) => (
              <div key={m.id} className="bar wide">
                <span>{m.name}</span>
                <span className="t"><i style={{ width: `${Math.max(0.5, (x.memory / most) * 100)}%`, background: x.memory === least ? "var(--persist)" : undefined }} /></span>
                <span className="v">{fmtBytes(x.memory)}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="row">
            {rows.map(({ m }) => (
              <Btn key={m.id} aria-label={`I think: ${m.name}`} onClick={() => setGuess(m.id)}>{m.name}</Btn>
            ))}
            <Btn kind="quiet" onClick={() => setGuess("")}>Show the answer</Btn>
          </div>
        )}
      </div>
      {guess && <p className={`verdict ${right ? "ok" : "no"}`} style={{ margin: 0 }} aria-live="polite">{right ? (rows.filter((r) => r.x.memory === least).length > 1 ? "Yes. More than one way needs this little memory." : "Yes, this one is the smallest.") : "No, another one is smaller."} Now open the smallest one and read its weak point.</p>}
      <Seg named label="Look at one way" value={cur.m.id} options={rows.map(({ m }) => [m.id, m.name] as const)} onChange={setPicked} />
      <Stats
        items={[
          ["Keys", n(cur.x.keys)],
          ["Stored as", cur.x.encoding],
          ["Read: bytes in the answer", n(cur.x.read.bytesIn)],
          ["Update: commands", cur.x.update.commands],
          ["Update: bytes sent", n(cur.x.update.bytesOut)],
        ]}
      />
      <div className="cols2">
        <Talk title={`Read: ${c.question}`} x={cur.x.read} />
        <Talk title={`Update: ${c.change}`} x={cur.x.update} gap={cur.m.gap} />
      </div>
      <p style={{ margin: 0 }} aria-live="polite"><b>Weak point:</b> {cur.m.breaks}</p>
    </LabFrame>
  );
}
