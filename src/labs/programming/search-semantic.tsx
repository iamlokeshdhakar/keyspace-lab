"use client";
import { useState } from "react";
import { Btn, LabFrame, Range, Stats } from "@/components/ui";
import { judge, PROMPTS } from "@/sims/search";

const VERDICT = { hit: ["right", "ok"], false: ["wrong", "bad"], miss: ["asks the model", ""] } as const;

export function Semantic() {
  const [need, setNeed] = useState(0.85);
  const [own, setOwn] = useState(false);
  const [stale, setStale] = useState(false);
  const [harm, setHarm] = useState(20);
  const rows = PROMPTS.map((p) => ({ p, v: judge(p, need, own, stale) }));
  const count = (v: "hit" | "false" | "miss") => rows.filter((x) => x.v === v).length;
  const cost = count("miss") + harm * count("false");
  return (
    <LabFrame id="search" title="A cache that compares the meaning" onReset={() => (setNeed(0.85), setOwn(false), setStale(false), setHarm(20))}>
      <div className="row">
        <Range label="Similarity needed" value={need} min={0.5} max={1} step={0.01} onChange={setNeed} />
        <Range label="One wrong answer costs as much as" value={harm} min={0} max={100} step={5} unit=" model calls" onChange={setHarm} />
      </div>
      <div className="row">
        <label className="check">
          <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} /> Only answers of the same customer
        </label>
        <Btn onClick={() => setStale(!stale)}>{stale ? "Store the new price answer" : "Change the price of Pro"}</Btn>
      </div>
      <Stats
        items={[
          ["Right answers from the cache", count("hit"), "good"],
          ["Wrong answers from the cache", count("false"), count("false") ? "bad" : undefined],
          ["Model calls", count("miss")],
          ["Cost with the cache, in model calls", cost, cost > PROMPTS.length ? "bad" : "good"],
          ["Cost without a cache", PROMPTS.length],
        ]}
      />
      <div className="scroll" tabIndex={0} role="group" aria-label="Table: twelve questions and what the cache does">
        <table>
          <thead>
            <tr>
              <th>New question</th>
              <th>Answer</th>
              <th>Nearest question in the cache</th>
              <th>Similarity</th>
              <th>Distance</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, v }) => (
              <tr key={p.text}>
                <td>{p.text}</td>
                <td>
                  <span className={`chip ${VERDICT[v][1]}`}>{VERDICT[v][0]}</span>
                </td>
                <td>
                  {p.cached}
                  {p.otherTenant ? " (of another customer)" : ""}
                </td>
                <td>{p.similarity.toFixed(2)}</td>
                <td>{(1 - p.similarity).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </LabFrame>
  );
}
