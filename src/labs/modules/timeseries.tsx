"use client";
import { useState } from "react";
import { Btn, LabFrame, LabParts, Log, Range, Seg, Stats } from "@/components/ui";
import { versionTitle } from "./title";
import { newSeries, reading, tsAdd, visible, type Agg, type Clock, type Dup, type Series, type Shape, type TsBits } from "@/sims/timeseries";

type Row = { ts: number; v: number; bits: TsBits | null };
type Entry = { text: string; kind: "info" | "good" | "bad" };

export function TimeSeriesLab({ variant = "" }: { variant?: string }) {
  const [key, setKey] = useState(0);
  const Body = variant === "retention" ? Retention : Compression;
  return (
    <LabFrame inside id="timeseries" title={versionTitle("timeseries", variant)} onReset={() => setKey((k) => k + 1)}>
      <Body key={key} />
    </LabFrame>
  );
}

function Compression() {
  const [clock, setClock] = useState<Clock>("regular");
  const [shape, setShape] = useState<Shape>("steady");
  const [jitter, setJitter] = useState(30);
  const [s, setS] = useState<Series>(() => newSeries());
  const [rows, setRows] = useState<Row[]>([]);
  const restart = () => (setS(newSeries()), setRows([]));
  const add = (k: number) => {
    let cur = s;
    const out: Row[] = [];
    for (let j = 0; j < k; j++) {
      const [ts, v] = reading(rows.length + j, clock, shape, jitter);
      const r = tsAdd(cur, ts, v);
      cur = r.series;
      out.push({ ts, v, bits: r.bits });
    }
    setS(cur);
    setRows([...rows, ...out]);
  };
  const coded = rows.filter((r) => r.bits);
  const bits = coded.reduce((n, r) => n + (r.bits as TsBits).tsBits + (r.bits as TsBits).valBits, 0);
  const per = coded.length ? bits / coded.length : 0;
  return (
    <LabParts>
      <div className="row end">
        <Seg named label="When the numbers arrive" value={clock} options={[["regular", "Exactly every second"], ["jittery", "A little early or late"]]} onChange={(c) => (setClock(c), restart())} />
        <Seg named label="The numbers" value={shape} options={[["steady", "Always 21.5"], ["drift", "Sometimes 0.1 more"], ["noisy", "Always different"]]} onChange={(x) => (setShape(x), restart())} />
        {clock === "jittery" && <Range label="Early or late by up to" unit=" ms" value={jitter} min={1} max={500} onChange={(j) => (setJitter(j), restart())} />}
      </div>
      <div className="row">
        <Btn kind="primary" onClick={() => add(1)}>
          Add one (TS.ADD)
        </Btn>
        <Btn onClick={() => add(10)}>Add 10</Btn>
        <Btn onClick={() => add(100)}>Add 100</Btn>
      </div>
      <Stats
        items={[
          ["Samples", s.total],
          ["Bits for each sample, on average", per ? per.toFixed(1) : "none yet"],
          ["Without compression", "128 bits"],
          ["Samples that fit into 4 KB", per ? Math.floor((4096 * 8) / per).toLocaleString("en-US") : "?"],
        ]}
      />
      <div className="scroll" tabIndex={0} aria-label="Last samples and their cost in bits">
        <table aria-live="polite">
          <thead>
            <tr>
              <th>Time in ms</th>
              <th>Change of the gap</th>
              <th>Bits for the time</th>
              <th>Number</th>
              <th>Bits for the number</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(-8).map((r, i) => (
              <tr key={rows.length - 8 + i}>
                <td>{r.ts}</td>
                <td>{r.bits ? r.bits.dd : "first"}</td>
                <td>{r.bits ? r.bits.tsBits : 64}</td>
                <td>{r.v}</td>
                <td>{r.bits ? r.bits.valBits : 64}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="muted small">Add a sample. The first one is stored without compression, in 128 bits.</p>}
    </LabParts>
  );
}

function Retention() {
  const [chunk, setChunk] = useState<"128" | "512" | "4096">("128");
  const [retention, setRetention] = useState(30);
  const [agg, setAgg] = useState<Agg | "none">("avg");
  const [dup, setDup] = useState<Dup>("block");
  const fresh = (c = chunk, r = retention, a = agg, d = dup): Series => ({ ...newSeries(Number(c), r * 1000, d), rule: a === "none" ? null : { agg: a, bucket: 10000, open: null } });
  const [s, setS] = useState<Series>(() => fresh());
  const [i, setI] = useState(0);
  const [log, setLog] = useState<Entry[]>([]);
  const restart = (...a: Parameters<typeof fresh>) => (setS(fresh(...a)), setI(0), setLog([]));
  const add = (k: number) => {
    let cur = s;
    const notes: Entry[] = [];
    for (let j = 0; j < k; j++) {
      const r = tsAdd(cur, ...reading(i + j, "regular", "noisy"));
      cur = r.series;
      if (r.note) notes.push({ text: `${reading(i + j, "regular", "noisy")[0]}: ${r.note}`, kind: "info" });
    }
    setS(cur);
    setI(i + k);
    setLog([...log, ...notes].slice(-20));
  };
  const again = () => {
    if (!s.last) return;
    const r = tsAdd(s, s.last[0], 99);
    setS(r.series);
    setLog([...log, { text: `The number 99 for the time ${s.last[0]}, which is already there: ${r.error ? "Redis refuses it, because the rule is BLOCK." : r.note}`, kind: r.error ? ("bad" as const) : ("good" as const) }].slice(-20));
  };
  const shown = visible(s).length;
  return (
    <LabParts>
      <div className="row end">
        <Seg named label="Size of a chunk" value={chunk} options={[["128", "128 B"], ["512", "512 B"], ["4096", "4 KB"]]} onChange={(c) => (setChunk(c), restart(c))} />
        <Range label="Keep for (RETENTION)" unit=" s" value={retention} min={0} max={60} step={5} onChange={(r) => (setRetention(r), restart(chunk, r))} />
        <Seg named label="Rule: one number for each 10 seconds" value={agg} options={[["none", "No rule"], ["avg", "Average"], ["max", "Highest"], ["count", "How many"]]} onChange={(a) => (setAgg(a), restart(chunk, retention, a))} />
        <Seg named label="Same time again" value={dup} options={[["block", "Refuse (BLOCK)"], ["last", "Take the new one (LAST)"], ["sum", "Add both (SUM)"], ["max", "Keep the higher (MAX)"]]} onChange={(d) => (setDup(d), setS({ ...s, duplicate: d }))} />
      </div>
      <div className="row">
        <Btn kind="primary" onClick={() => add(10)}>
          Add 10 seconds
        </Btn>
        <Btn onClick={() => add(50)}>Add 50 seconds</Btn>
        <Btn onClick={again} disabled={!s.last}>
          Send the last time again
        </Btn>
      </div>
      <Stats
        items={[
          ["Samples in memory", s.total],
          ["Samples that a query gives you", shown, shown < s.total ? "bad" : undefined],
          ["Samples deleted", s.dropped],
          ["Chunks", s.chunks.length],
        ]}
      />
      <div className="chips" role="group" aria-label="Chunks, oldest first">
        {s.chunks.map((c) => (
          <span key={c.start} className="chip mem">
            {c.start} to {c.samples[c.samples.length - 1][0]}: {c.samples.length} {c.samples.length === 1 ? "sample" : "samples"}
          </span>
        ))}
      </div>
      {s.rule && (
        <div className="panel">
          <h4>
            The second series, one number for each 10 seconds: {s.dest.length}
          </h4>
          <div className="chips">
            {s.dest.slice(-8).map(([t, v]) => (
              <span key={t} className="chip ok">
                {t}: {v}
              </span>
            ))}
            {s.rule.open && <span className="chip">from {s.rule.open.start}: still waiting, {s.rule.open.values.length} so far</span>}
          </div>
        </div>
      )}
      <Log entries={log} />
    </LabParts>
  );
}
