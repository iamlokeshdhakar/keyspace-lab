"use client";
import { useState } from "react";
import { LabFrame, Range, Seg } from "@/components/ui";
import { advice, bytesPerItem, CASES, judge, type Ask, type Loss, type Place, type Workload } from "@/sims/fit";

const NAME: Record<Place, string> = { database: "PostgreSQL alone", cache: "PostgreSQL with Redis as a cache", primary: "Redis alone" };
const LOSS: [Loss, string][] = [["none", "Nothing"], ["second", "About a second"], ["minutes", "Some minutes"], ["rebuild", "Everything, we can build it again"]];
const ASK: [Ask, string][] = [["key", "Always by its key"], ["planned", "In a few known ways"], ["adhoc", "New questions all the time"]];

export function FitLab() {
  const [w, setW] = useState<Workload>(CASES[1].w);
  const [name, setName] = useState(CASES[1].id);
  const set = <K extends keyof Workload>(k: K) => (v: Workload[K]) => (setW({ ...w, [k]: v }), setName(""));
  const pick = advice(w);
  return (
    <LabFrame id="fit" onReset={() => (setW(CASES[1].w), setName(CASES[1].id))}>
      <Seg label="Choose an example" value={name} options={CASES.map((c) => [c.id, c.name] as const)} onChange={(id) => (setName(id), setW(CASES.find((c) => c.id === id)?.w ?? w))} />
      <div className="row">
        <Range label="How many things, in millions" value={w.items} min={1} max={5000} onChange={set("items")} />
        <Range label="Size of one value" value={w.bytes} min={8} max={4000} step={4} unit=" bytes" onChange={set("bytes")} />
        <Range label="Memory of the server" value={w.ram} min={1} max={512} unit=" GB" onChange={set("ram")} />
      </div>
      <div className="row">
        <Range label="The database needs today" value={w.dbMs} min={1} max={100} unit=" ms" onChange={set("dbMs")} />
        <Range label="Popular part of the data" value={w.hot} min={1} max={100} unit="%" onChange={set("hot")} />
      </div>
      <div>
        <h4 style={{ marginBottom: 10 }}>What may a crash lose?</h4>
        <Seg label="What may a crash lose?" value={w.loss} options={LOSS} onChange={set("loss")} />
      </div>
      <div>
        <h4 style={{ marginBottom: 10 }}>How do people look for the data?</h4>
        <Seg label="How do people look for the data?" value={w.ask} options={ASK} onChange={set("ask")} />
      </div>
      <label className="check">
        <input type="checkbox" checked={w.related} onChange={(e) => set("related")(e.target.checked)} /> Several records depend on each other and must change together
      </label>
      <p className="small muted" style={{ margin: 0 }}>
        In Redis, one thing needs about {bytesPerItem(w.bytes).toLocaleString("en-US")} bytes: the value, a name of 20 letters, and what Redis adds to manage it.
      </p>
      <div className="cols3" aria-live="polite">
        {judge(w).map((v) => (
          <div key={v.place} className={`store ${v.place === "database" ? "disk" : v.place === "cache" ? "cache" : "buf"}`}>
            <h4>{NAME[v.place]}</h4>
            <p>{v.place === pick ? "Try this first" : !v.works ? "Has a problem" : v.findings.every((f) => f.ok) ? "Possible" : "Possible, with a weak point"}</p>
            <ul className="goals" style={{ margin: 0, fontSize: 15 }}>
              {v.findings.map((f) => (
                <li key={f.text}>
                  <span className={`g ${f.ok ? "ok" : ""}`} role="img" aria-label={f.ok ? "Fine" : "Problem"}>
                    {f.ok ? "✓" : "✕"}
                  </span>
                  <span>{f.text}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </LabFrame>
  );
}
