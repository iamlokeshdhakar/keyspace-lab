"use client";
import { useState } from "react";
import { Btn, LabFrame, Log, Range, Seg, Stats } from "@/components/ui";
import { FULLSYNC, fullSync, neededLimit, type FullSyncParams } from "@/sims/fullsync";

const span = (s: number) => (s < 1 ? "under 1 s" : s < 120 ? `${Math.round(s)} s` : s < 7200 ? `${Math.round(s / 60)} minutes` : s < 172800 ? `${Math.round(s / 3600)} hours` : `${Math.round(s / 86400)} days`);
const mbText = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} GB` : `${Math.round(m)} MB`);

/** The time a full sync takes, and whether the waiting changes break it. */
export function FullSyncLab() {
  const [p, setP] = useState<FullSyncParams>(FULLSYNC);
  const set = <K extends keyof FullSyncParams>(k: K) => (v: FullSyncParams[K]) => setP((x) => ({ ...x, [k]: v }));
  const r = fullSync(p);
  const parts: [string, number][] = [["Send the snapshot", r.sendSec], ["Load it", r.loadSec], ["Catch up", r.catchUpSec]];
  const top = Math.max(...parts.map((x) => x[1]), 1);
  return (
    <LabFrame id="replication" title="How long does a full sync take?" onReset={() => setP(FULLSYNC)}>
      <div className="row">
        <Range label="Size of the data" value={p.dataGb} min={1} max={100} unit=" GB" onChange={set("dataGb")} />
        <Range label="Sending" value={p.sendMb} min={10} max={1000} step={10} unit=" MB/s" onChange={set("sendMb")} />
        <Range label="Loading on the replica" value={p.loadMb} min={10} max={500} step={10} unit=" MB/s" onChange={set("loadMb")} />
        <Range label="New changes" value={p.changeMb} min={0} max={50} unit=" MB/s" onChange={set("changeMb")} />
      </div>
      <Seg named label="Connections for the sync" value={p.two ? "2" : "1"} options={[["1", "One, as in Redis 7"], ["2", "Two, as in Redis 8.12"]]} onChange={(v) => set("two")(v === "2")} />
      <Seg named label="Hard limit for waiting changes" value={String(p.limitMb)} options={[["256", "256 MB"], ["1000", "1 GB"], ["4000", "4 GB"]]} onChange={(v) => setP((x) => ({ ...x, limitMb: Number(v), softMb: Number(v) / 4 }))} />
      <div className="bars" role="img" aria-label={parts.map(([t, v]) => `${t}: ${span(v)}`).join(". ")}>
        {parts.map(([t, v]) => (
          <div key={t} className="bar">
            <span>{t}</span>
            <span className="t">
              <i style={{ width: `${(v / top) * 100}%` }} />
            </span>
            <span className="v">{span(v)}</span>
          </div>
        ))}
      </div>
      <Stats
        items={[
          ["All together", r.cutAt === null ? span(r.totalSec) : "never finished", r.cutAt === null ? undefined : "bad"],
          ["Changes that wait in the meantime", mbText(r.waitingMb)],
          ["They wait", p.two ? (r.where === "replica" ? "on the replica" : "on the replica, and the rest on the primary") : "on the primary"],
          ["The primary closes the connection", r.cutAt === null ? "no" : `after ${span(r.cutAt)}`, r.cutAt === null ? "good" : "bad"],
        ]}
      />
      <p className={`verdict ${r.cutAt === null ? "ok" : "no"}`} style={{ margin: 0 }} aria-live="polite">
        {r.cutAt === null
          ? "The sync gets to the end."
          : `Too many changes are waiting. The primary closes the connection (${r.why === "hard" ? "hard limit" : `soft limit, a quarter of the hard one, for over ${p.softSec} seconds`}), and the replica begins again. A hard limit of about ${mbText(neededLimit(p))} is safe here.`}
      </p>
    </LabFrame>
  );
}

interface LagState { t: number; value: number; copy: number; way: { at: number; value: number }[]; old: number; reads: number; log: { at: number; text: string; kind: "info" | "good" | "bad" }[] }
const lagStart = (): LagState => ({ t: 0, value: 1, copy: 1, way: [], old: 0, reads: 0, log: [{ at: 0, text: "Primary and replica both have the name \"Ana 1\".", kind: "info" }] });
const later = (s: LagState, ms: number): LagState => {
  const t = s.t + ms;
  const there = s.way.filter((w) => w.at <= t);
  return { ...s, t, copy: there.length ? there[there.length - 1].value : s.copy, way: s.way.filter((w) => w.at > t) };
};
/** One change, one replica that is a little behind, and somebody who reads. */
export function LagLab() {
  const [s, setS] = useState(lagStart);
  const [delay, setDelay] = useState(50);
  const say = (x: LagState, text: string, kind: "info" | "good" | "bad" = "info"): LagState => ({ ...x, log: [...x.log, { at: x.t, text, kind }].slice(-30) });
  const change = (wait: boolean) => {
    const value = s.value + 1;
    // One connection keeps the order, so a change never arrives before an earlier one.
    const at = Math.max(s.t + delay, ...s.way.map((w) => w.at));
    const n: LagState = { ...s, value, way: [...s.way, { at, value }] };
    if (!wait) return setS(say(n, `Changed to "Ana ${value}". The primary answers at once.`));
    const done = later(n, at + delay - s.t);
    setS(say(done, `Changed to "Ana ${value}", with WAIT 1 1000. The answer 1 comes after ${done.t - s.t} ms. Now the replica has it, too.`, "good"));
  };
  const read = (from: "primary" | "replica") => {
    const v = from === "primary" ? s.value : s.copy;
    const old = v !== s.value;
    setS(say({ ...s, reads: s.reads + 1, old: s.old + (old ? 1 : 0) }, `Read from the ${from}: "Ana ${v}"${old ? ". That is an old name." : "."}`, old ? "bad" : "good"));
  };
  return (
    <LabFrame id="replication" title="Read your own change" onReset={() => (setS(lagStart()), setDelay(50))}>
      <Range label="Time until a change reaches the replica" value={delay} min={10} max={500} step={10} unit=" ms" onChange={setDelay} />
      <div className="row">
        <Btn kind="primary" onClick={() => change(false)}>
          Change the name
        </Btn>
        <Btn onClick={() => change(true)}>Change it and WAIT</Btn>
        <Btn onClick={() => read("primary")}>Read from the primary</Btn>
        <Btn onClick={() => read("replica")}>Read from the replica</Btn>
        <Btn onClick={() => setS(later(s, 10))}>10 ms later</Btn>
        <Btn onClick={() => setS(later(s, 100))}>100 ms later</Btn>
      </div>
      <div className="cols2">
        <div className="node">
          <header>
            <b>primary</b>
          </header>
          <p style={{ margin: 0 }}>name: Ana {s.value}</p>
        </div>
        <div className="node rep">
          <header>
            <b>replica</b>
            <span className={`tag ${s.copy === s.value ? "ok" : "bad"}`}>{s.copy === s.value ? "up to date" : "behind"}</span>
          </header>
          <p style={{ margin: 0 }}>name: Ana {s.copy}</p>
        </div>
      </div>
      <Stats items={[["Clock", `${s.t} ms`], ["Changes on the way", s.way.length], ["Reads", s.reads], ["Old answers", s.old, s.old ? "bad" : undefined]]} />
      <Log entries={s.log} unit={(t) => `${t} ms`} />
    </LabFrame>
  );
}
