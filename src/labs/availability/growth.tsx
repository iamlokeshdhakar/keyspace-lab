"use client";
import { useState } from "react";
import { Btn, LabFrame, Range, Seg, Stats } from "@/components/ui";
import { plan, PRESETS, shardsNeeded, type Resource, type Setup } from "@/sims/growth";
import { ShareLab, ShopLab } from "./shop";

const pct = (n: number) => `${Math.round(n * 100)}%`;

const FULL: Record<Resource, string> = { Memory: "the memory", "Main thread": "the main thread", Network: "the network" };
const TITLES: Record<string, string> = { capacity: "What is full first?", replicas: "More servers for reading", hotkey: "One very busy key" };

/** What the numbers mean, in one or two sentences. */
function advice(s: Setup): string {
  const now = plan(s);
  const twice = plan({ ...s, shards: s.shards * 2 });
  const cpu = (p: typeof now) => p.uses[1].used;
  if (now.first.used <= 1) return `It fits. Everything could grow to ${now.room.toFixed(1)} times as much. Then ${FULL[now.first.resource]} is full first.`;
  const needed = shardsNeeded(s);
  const over = `It doesn't fit: ${FULL[now.first.resource]} would need ${pct(now.first.used)}.`;
  if (needed) return `${over} With ${needed} primar${needed === 1 ? "y" : "ies"} and nothing else changed, it would fit.`;
  return `${over} More primaries don't solve this. With twice as many, the busiest main thread goes from ${pct(cpu(now))} to ${pct(cpu(twice))}, because one key is always on one server.`;
}

export function GrowthLab({ variant = "capacity" }: { variant?: string }) {
  if (variant === "shop") return <ShopLab />;
  if (variant === "share") return <ShareLab />;
  return <PlanLab variant={variant} />;
}

function PlanLab({ variant }: { variant: string }) {
  const start = PRESETS[variant] ?? PRESETS.capacity;
  const [s, setS] = useState(start);
  const set = (k: keyof Setup) => (v: number) => setS({ ...s, [k]: v });
  const p = plan(s);
  const fits = p.first.used <= 1;
  return (
    <LabFrame id="growth" title={TITLES[variant] ?? TITLES.capacity} onReset={() => setS(start)}>
      <div className="cols2 side">
        <div role="group" className="stack" aria-label="The program">
          <h4>The program</h4>
          <Range label="Commands in a second" value={s.ops} min={10} max={1000} step={10} unit="k" onChange={set("ops")} />
          <Range label="How many of them read" value={s.reads} min={0} max={100} step={5} unit="%" onChange={set("reads")} />
          <Range label="Data" value={s.data} min={1} max={400} unit=" GB" onChange={set("data")} />
          <Range label="Size of one value" value={s.value} min={100} max={20000} step={100} unit=" B" onChange={set("value")} />
          <Range label="Commands for the busiest key" value={s.hot} min={0} max={80} step={5} unit="%" onChange={set("hot")} />
          <h4>One server</h4>
          <Range label="Its memory" value={s.ram} min={8} max={256} step={8} unit=" GB" onChange={set("ram")} />
          <Range label="What its main thread can do" value={s.cpu} min={20} max={500} step={10} unit="k/s" onChange={set("cpu")} />
          <Range label="Its network" value={s.net} min={1} max={50} unit=" Gbit/s" onChange={set("net")} />
        </div>
        <div role="group" className="stack" aria-label="The servers">
          <h4>All servers together</h4>
          <Range label="Primaries" value={s.shards} min={1} max={24} onChange={set("shards")} />
          <Range label="Replicas for each primary" value={s.replicas} min={0} max={3} onChange={set("replicas")} />
          <Seg named label="Who answers reads?" value={s.readReplicas ? "all" : "primary"} options={[["primary", "Only the primary"], ["all", "Replicas, too"]]} onChange={(v) => setS({ ...s, readReplicas: v === "all" })} />
          <Range label="Busy key: answered from the program's own memory" value={s.local} min={0} max={99} step={1} unit="%" onChange={set("local")} />
          <Range label="Busy key: stored under so many names" value={s.copies} min={1} max={12} onChange={set("copies")} />
          <Range label="Free memory on top of the data" value={s.headroom} min={0} max={100} step={10} unit="%" onChange={set("headroom")} />
          <div className="row">
            <Btn onClick={() => setS({ ...s, ops: Math.min(1000, s.ops * 2), data: Math.min(400, s.data * 2) })}>Everything doubles</Btn>
            <Btn onClick={() => setS({ ...s, shards: Math.min(24, s.shards * 2) })}>Twice as many primaries</Btn>
          </div>
        </div>
      </div>
      <div className="panel">
        <h4>The busiest server</h4>
        <div className="bars av-bars">
          {p.uses.map((u) => (
            <div key={u.resource} className="bar">
              <span>
                {u.resource}
                {u === p.first ? " (full first)" : ""}
              </span>
              <span className="t" role="img" aria-label={`${u.resource}: ${pct(u.used)}, ${u.text}`}>
                <i className={u.used > 1 ? "over" : ""} style={{ width: `${Math.min(100, u.used * 100)}%` }} />
              </span>
              <span className="v">{pct(u.used)}</span>
            </div>
          ))}
        </div>
        <p className="small muted" style={{ margin: "8px 0 0" }}>
          {p.uses.map((u) => `${u.resource}: ${u.text}.`).join(" ")}
        </p>
      </div>
      <Stats
        items={[
          ["Servers", p.servers],
          ["Full first", p.first.resource, fits ? undefined : "bad"],
          ["The busiest primary runs", `${Math.round(p.primary)}k in a second`],
          ["Each of its replicas runs", s.replicas ? `${Math.round(p.replica)}k in a second` : "none"],
          ["Can an answer be old?", s.readReplicas && s.replicas ? "yes, from a replica" : s.local && s.hot ? "yes, from the program's memory" : "no"],
        ]}
      />
      <p className={`verdict ${fits ? "ok" : "no"}`} style={{ margin: 0 }} aria-live="polite">
        {advice(s)}
      </p>
      {!s.replicas && <p className="small muted" style={{ margin: 0 }}>Without a replica, nobody has the data of a primary that breaks.</p>}
    </LabFrame>
  );
}
