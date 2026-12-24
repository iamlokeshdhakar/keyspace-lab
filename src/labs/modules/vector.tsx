"use client";
import { useMemo, useState } from "react";
import { Btn, LabFrame, LabParts, Range, Seg, Stats } from "@/components/ui";
import { makeRng } from "@/engine/util";
import { versionTitle } from "./title";
import { build, samplePoints, search, type Graph, type Quant } from "@/sims/hnsw";

const POINTS = samplePoints(400, makeRng(7));
const px = (x: number) => 12 + ((x + 1) / 2) * 336;
const QUERIES = samplePoints(60, makeRng(99));
type MS = "4" | "8" | "16";
type EfC = "8" | "32" | "200";

function useGraph(n: number, m: MS, efc: EfC, quant: Quant): Graph {
  return useMemo(() => build(POINTS.slice(0, n), Number(m), Number(efc), quant, makeRng(11)), [n, m, efc, quant]);
}

export function VectorLab({ variant = "" }: { variant?: string }) {
  const [key, setKey] = useState(0);
  const Body = variant === "tradeoffs" ? Tradeoffs : Layers;
  return (
    <LabFrame inside id="vector" title={versionTitle("vector", variant)} onReset={() => setKey((k) => k + 1)}>
      <Body key={key} />
    </LabFrame>
  );
}

function Controls({ m, setM, efc, setEfc, quant, setQuant }: { m: MS; setM: (v: MS) => void; efc: EfC; setEfc: (v: EfC) => void; quant: Quant; setQuant: (q: Quant) => void }) {
  return (
    <div className="row end">
      <Seg named label="Links for each point (M)" value={m} options={[["4", "4"], ["8", "8"], ["16", "16"]]} onChange={setM} />
      <Seg named label="Care when adding (EF of VADD)" value={efc} options={[["8", "8"], ["32", "32"], ["200", "200"]]} onChange={setEfc} />
      <Seg named label="Size of each number" value={quant} options={[["noquant", "4 bytes (NOQUANT)"], ["q8", "1 byte (Q8)"], ["bin", "1 bit (BIN)"]]} onChange={setQuant} />
    </div>
  );
}

function Layers() {
  const [n, setN] = useState(120);
  const [m, setM] = useState<MS>("4");
  const [efc, setEfc] = useState<EfC>("32");
  const [quant, setQuant] = useState<Quant>("noquant");
  const [qx, setQx] = useState(0.3);
  const [qy, setQy] = useState(-0.2);
  const [count, setCount] = useState(5);
  const [ef, setEf] = useState(5);
  const [step, setStep] = useState(0);
  const g = useGraph(n, m, efc, quant);
  const r = useMemo(() => search(g, [qx, qy], count, ef), [g, qx, qy, count, ef]);
  const at = Math.min(step, r.layers.length - 1);
  const t = r.layers[at];
  const last = at === r.layers.length - 1;
  const seen = new Set(r.layers.slice(0, at + 1).flatMap((x) => x.visited));
  const perLayer = Array.from({ length: g.maxLevel + 1 }, (_, l) => g.nodes.filter((x) => x.level >= l).length);
  return (
    <LabParts>
      <div className="side">
        <Controls m={m} setM={(v) => (setM(v), setStep(0))} efc={efc} setEfc={(v) => (setEfc(v), setStep(0))} quant={quant} setQuant={(q) => (setQuant(q), setStep(0))} />
      </div>
      <div className="row end">
        <Range label="Your point: left to right" value={qx} min={-1} max={1} step={0.05} onChange={(v) => (setQx(v), setStep(0))} />
        <Range label="Your point: bottom to top" value={qy} min={-1} max={1} step={0.05} onChange={(v) => (setQy(v), setStep(0))} />
        <Range label="Neighbours to find (COUNT)" value={count} min={1} max={10} onChange={setCount} />
        <Range label="Care when searching (EF of VSIM)" value={ef} min={1} max={60} onChange={setEf} />
      </div>
      <div className="row">
        <Btn kind="primary" onClick={() => setStep(last ? 0 : at + 1)}>
          {last ? "Start again at the top" : "Go one layer down"}
        </Btn>
        <Btn onClick={() => setStep(r.layers.length - 1)}>Go to the lowest layer</Btn>
        <Btn onClick={() => (setN(Math.min(400, n + 40)), setStep(0))} disabled={n >= 400}>
          Add 40 points (VADD)
        </Btn>
      </div>
      <Stats
        items={[
          ["Points", n],
          ["Points on each layer, from the lowest", perLayer.join(", ")],
          ["Points that Redis compared", last ? r.evals : `${seen.size} so far`],
          ["Points to compare without layers", n],
          [`Found of the ${count} nearest (recall)`, last ? `${Math.round(r.recall * 100)}%` : "after the lowest layer", last && r.recall < 1 ? "bad" : undefined],
        ]}
      />
      <div className="scroll" tabIndex={0} aria-label={`Layer ${t?.layer} of the graph with the query`}>
        <svg className="plot" viewBox="0 0 360 360" role="img" aria-label={`Points and links on layer ${t?.layer}`} style={{ maxWidth: 460, minWidth: 300 }}>
          {g.nodes.filter((x) => x.level >= (t?.layer ?? 0)).flatMap((a) => (a.links[t?.layer ?? 0] ?? []).filter((b) => b > a.id).map((b) => <line key={`${a.id}-${b}`} x1={px(a.p[0])} y1={px(-a.p[1])} x2={px(g.nodes[b].p[0])} y2={px(-g.nodes[b].p[1])} stroke="var(--line-strong)" strokeWidth={0.7} />))}
          {g.nodes.map((a) => {
            const on = a.level >= (t?.layer ?? 0);
            const hit = last && r.results.includes(a.id);
            return <circle key={a.id} cx={px(a.p[0])} cy={px(-a.p[1])} r={on ? 3 + Math.min(a.level, 3) : 1.6} fill={hit ? "var(--accent)" : t?.visited.includes(a.id) ? "var(--memory)" : on ? "var(--ink-2)" : "var(--line-strong)"} />;
          })}
          {last && r.exact.filter((e) => !r.results.includes(e)).map((e) => <circle key={`x${e}`} cx={px(g.nodes[e].p[0])} cy={px(-g.nodes[e].p[1])} r={7} fill="none" stroke="var(--fail)" strokeDasharray="2 2" />)}
          <path d={`M${px(qx) - 6} ${px(-qy)}h12M${px(qx)} ${px(-qy) - 6}v12`} stroke="var(--client)" strokeWidth={2.5} />
        </svg>
      </div>
      <p aria-live="polite" style={{ margin: 0 }}>
        {t
          ? `This is layer ${t.layer}. Redis compared ${t.visited.length} ${t.visited.length === 1 ? "point" : "points"} here. ${last ? `The ${count === 1 ? "nearest one is" : `${count} nearest ones are`} the answer. They have a strong colour.` : "From the nearest one, it goes one layer down."}`
          : "No points."}
        {last && r.recall < 1 ? ` The dashed circles are nearer points that the search didn't find.` : ""}
      </p>
    </LabParts>
  );
}

function Tradeoffs() {
  const [m, setM] = useState<MS>("4");
  const [efc, setEfc] = useState<EfC>("8");
  const [quant, setQuant] = useState<Quant>("noquant");
  const g = useGraph(400, m, efc, quant);
  const rows = useMemo(
    () =>
      [5, 10, 20, 40, 80].map((ef) => {
        const rs = QUERIES.map((q) => search(g, q, 5, ef));
        return { ef, recall: rs.reduce((s, x) => s + x.recall, 0) / rs.length, evals: rs.reduce((s, x) => s + x.evals, 0) / rs.length };
      }),
    [g],
  );
  const links = g.nodes.reduce((s, x) => s + x.links.reduce((a, l) => a + l.length, 0), 0);
  return (
    <LabParts>
      <div className="side">
        <Controls m={m} setM={setM} efc={efc} setEfc={setEfc} quant={quant} setQuant={setQuant} />
      </div>
      <Stats
        items={[
          ["Points", g.nodes.length],
          ["Links in all, 8 bytes each", links],
          ["Layers", g.maxLevel + 1],
          ["Memory for each number", quant === "noquant" ? "4 bytes" : quant === "q8" ? "1 byte" : "1 bit"],
        ]}
      />
      <div className="scroll" tabIndex={0} aria-label="Recall and work for each search EF">
        <table aria-live="polite">
          <thead>
            <tr>
              <th>Care when searching (EF)</th>
              <th>Found of the 5 nearest</th>
              <th>Points compared</th>
              <th>All points</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.ef}>
                <td>{x.ef}</td>
                <td className={x.recall < 0.9 ? "bad" : undefined}>{Math.round(x.recall * 100)}%</td>
                <td>{x.evals.toFixed(0)}</td>
                <td>{g.nodes.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        These are averages of 60 searches. The points here have only two numbers, so BIN keeps only two bits of each point. Real vectors have hundreds of numbers, so BIN works much better there.
      </p>
    </LabParts>
  );
}
