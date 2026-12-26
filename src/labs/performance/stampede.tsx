"use client";
import { useMemo, useState } from "react";
import { Btn, LabFrame, Pick, Range, Seg, Stats } from "@/components/ui";
import { BUCKET_MS, DEFAULT_STAMPEDE, LOCK_MS, NEGATIVE_TTL_MS, runStampede, type StampedeParams, type Strategy } from "@/sims/stampede";

const STRATEGIES: [Strategy, string][] = [
  ["none", "No protection"],
  ["lock", "A lock"],
  ["early", "Renew it early"],
  ["swr", "Give the old value"],
  ["jitter", "Different times (±20%)"],
];
const WHAT: Record<Strategy, string> = {
  none: "Everybody who doesn't find the key asks the database, until the first answer is saved.",
  lock: `The first one sets a lock with SET lock NX PX ${LOCK_MS} and asks the database. The others wait 50 ms and look again. Then they wait twice as long each time, up to 1 second.`,
  early: "Shortly before the time is over, one reader renews the value by chance. The closer the end, the more likely it is.",
  swr: "When the time is over, everybody still gets the old value for a while. In the background, one task fetches the new one.",
  jitter: "Each key gets its own time, up to 20% shorter or longer. So keys that were saved together don't end together.",
};
const START: Record<string, Partial<StampedeParams>> = { avalanche: { keys: 200 }, penetration: { missingShare: 20 } };
const ms = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${n.toFixed(n < 10 ? 1 : 0)} ms`);

export function StampedeLab({ variant = "" }: { variant?: string }) {
  const first = { ...DEFAULT_STAMPEDE, ...START[variant] };
  const [p, setP] = useState<StampedeParams>(first);
  const set = <K extends keyof StampedeParams>(k: K) => (v: StampedeParams[K]) => setP((x) => ({ ...x, [k]: v }));
  const r = useMemo(() => runStampede(p), [p]);
  const capacity = (p.dbSlots * 1000) / p.dbMs;
  const peak = Math.max(1, ...r.timeline);
  return (
    <LabFrame id="stampede" title="When keys expire" onReset={() => setP(first)}>
      <Seg named label="Protection" value={p.strategy} options={STRATEGIES} onChange={set("strategy")} />
      <p className="small muted" style={{ margin: 0 }}>
        {WHAT[p.strategy]}
      </p>
      <div className="row">
        <Range label="Reads in a second" value={p.rate} min={100} max={2000} step={100} onChange={set("rate")} />
        <Range label="Time to live" value={p.ttlS} min={2} max={12} unit=" s" onChange={set("ttlS")} />
      </div>
      <div className="row end">
        <Range label="Time for one database query" value={p.dbMs} min={10} max={500} step={10} unit=" ms" onChange={set("dbMs")} />
        <Range label="Queries at the same time" value={p.dbSlots} min={1} max={50} onChange={set("dbSlots")} />
        <Pick label="Number of keys" size="w-s" value={String(p.keys)} options={["1", "20", "200"]} onChange={(v) => set("keys")(Number(v))} />
      </div>
      <div className="row end">
        <Range label="Reads for things that don't exist" value={p.missingShare} min={0} max={50} step={5} unit="%" onChange={set("missingShare")} />
        {p.missingShare > 0 && (
          <>
            <Seg named label="Which missing things?" value={p.missingIds} options={[["few", "The same few again and again"], ["random", "Always different ones"]]} onChange={set("missingIds")} />
            <Seg named label="Save the answer 'not there'?" value={p.negative ? "on" : "off"} options={[["off", "No"], ["on", `Yes, for ${NEGATIVE_TTL_MS / 1000} s`]]} onChange={(v) => set("negative")(v === "on")} />
            <Seg named label="Bloom filter?" value={p.bloom ? "on" : "off"} options={[["off", "No filter"], ["on", "Filter, wrong in 1%"]]} onChange={(v) => set("bloom")(v === "on")} />
          </>
        )}
      </div>
      <Stats
        items={[
          ["Database queries", r.dbQueries.toLocaleString("en-US")],
          ["Most in one second", r.peakPerSec, r.peakPerSec > capacity ? "bad" : undefined],
          ["Longest line in front of the database", r.maxQueue, r.maxQueue > 0 ? "bad" : "good"],
          ["p99 of the reads", ms(r.p99)],
          ["Slowest read", ms(r.max)],
          ["Old values given", r.stale],
          ["Reads that gave up after 5 s", r.gaveUp, r.gaveUp ? "bad" : undefined],
        ]}
      />
      <div className="wave" role="img" aria-label={`Database queries in each quarter of a second, from the moment when all keys are saved. The most were ${peak.toLocaleString("en-US")}.`}>
        {r.timeline.map((n, i) => (
          <i key={i} className={(n * 1000) / BUCKET_MS > capacity ? "bad" : ""} style={{ height: `${n ? Math.max(1.5, (n / peak) * 100) : 0}%` }} />
        ))}
      </div>
      <div className="alloc-h" style={{ margin: 0, position: "relative" }}>
        <span>0 s: saved</span>
        {/* Below the moment at which the keys end. */}
        <span style={{ position: "absolute", left: `${(p.ttlS * 100000) / r.durationMs}%`, transform: "translateX(-50%)", whiteSpace: "nowrap" }}>{p.ttlS} s: they end</span>
        <span>{r.durationMs / 1000} s</span>
      </div>
      <p aria-live="polite" style={{ margin: 0 }}>
        The database can do {Math.round(capacity).toLocaleString("en-US")} queries in a second. {r.dbQueries > 0 ? `It got ${r.dbQueries.toLocaleString("en-US")}${r.dbMissing ? `, and ${r.dbMissing.toLocaleString("en-US")} of them for things that don't exist` : ""}.` : "Nobody asked it."} {r.waited ? `${r.waited.toLocaleString("en-US")} reads waited more than 10 ms.` : "No read waited more than 10 ms."}
      </p>
      <Btn onClick={() => set("seed")(p.seed + 1)}>Roll the dice again</Btn>
    </LabFrame>
  );
}
