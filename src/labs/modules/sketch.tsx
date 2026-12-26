"use client";
import { useMemo, useState } from "react";
import { Btn, Field, LabFrame, LabParts, Range, Seg, Stats } from "@/components/ui";
import { bloomAdd, bloomExists, bloomHash, bloomNew, bloomPositions, bucketsOf, cuckooAdd, cuckooDel, cuckooExists, cuckooNew, setBits, type Cuckoo } from "@/sims/sketch";
import { CmsPanel, TopKPanel } from "./sketch-counts";
import { versionTitle } from "./title";

const PROBES = Array.from({ length: 2000 }, (_, i) => `probe:${i}`);
const pct = (x: number) => `${(100 * x).toFixed(x < 0.01 ? 2 : 1)}%`;

export function SketchLab({ variant = "" }: { variant?: string }) {
  const v = variant || "bloom";
  const [key, setKey] = useState(0);
  const Panel = v === "cuckoo" ? CuckooPanel : v === "cms" ? CmsPanel : v === "topk" ? TopKPanel : BloomPanel;
  return (
    <LabFrame inside id="sketch" title={versionTitle("sketch", v)} onReset={() => setKey((k) => k + 1)}>
      <Panel key={key} />
    </LabFrame>
  );
}

/** Bits as small squares, 48 to a row. Squares holding one of `mark` are drawn in the accent colour. */
function BitGrid({ bits, isSet, mark, label }: { bits: number; isSet: (i: number) => boolean; mark: number[]; label: string }) {
  const per = 48;
  const rows = Math.ceil(bits / per);
  const marked = new Set(mark);
  return (
    <div className="scroll" tabIndex={0} aria-label={label}>
      <svg className="plot" viewBox={`0 0 ${per * 7} ${rows * 7}`} role="img" aria-label={label} style={{ maxWidth: 560 }}>
        {Array.from({ length: bits }, (_, i) => (
          <rect key={i} x={(i % per) * 7} y={Math.floor(i / per) * 7} width={6} height={6} fill={marked.has(i) ? "var(--accent)" : isSet(i) ? "var(--memory)" : "var(--panel-2)"} />
        ))}
      </svg>
    </div>
  );
}

function BloomPanel() {
  const [capacity, setCapacity] = useState(100);
  const [error, setError] = useState<"0.1" | "0.01" | "0.001">("0.01");
  const [mode, setMode] = useState<"scaling" | "nonscaling">("scaling");
  const [n, setN] = useState(0);
  const [probe, setProbe] = useState("user:7");
  const [asked, setAsked] = useState<string | null>(null);
  const f = useMemo(() => {
    const b = bloomNew(capacity, Number(error), mode === "nonscaling");
    let swallowed = 0;
    let refused = 0;
    for (let i = 0; i < n; i++) {
      const r = bloomAdd(b, `user:${i}`);
      if (r === 0) swallowed++;
      if (r === -2) refused++;
    }
    const fp = PROBES.filter((p) => bloomExists(b, p)).length / PROBES.length;
    return { b, swallowed, refused, fp };
  }, [capacity, error, mode, n]);
  const first = f.b.layers[0];
  const shown = asked ? bloomPositions(first, bloomHash(asked)) : [];
  const answer = asked ? bloomExists(f.b, asked) : null;
  const wasAdded = asked ? /^user:(\d+)$/.test(asked) && Number(asked.slice(5)) < n : false;
  return (
    <LabParts>
      <div className="row end">
        <Range label="Items that you expect" value={capacity} min={50} max={500} step={50} onChange={(c) => (setCapacity(c), setN(0))} />
        <Seg named label="Wrong yes answers you accept" value={error} options={[["0.1", "10%"], ["0.01", "1%"], ["0.001", "0.1%"]]} onChange={(e) => (setError(e), setN(0))} />
        <Seg named label="When it is full" value={mode} options={[["scaling", "Add a layer"], ["nonscaling", "Take no more (NONSCALING)"]]} onChange={(m) => (setMode(m), setN(0))} />
      </div>
      <div className="row">
        <Btn onClick={() => setN(n + 10)} disabled={n >= 2000}>
          Add 10 items
        </Btn>
        <Btn onClick={() => setN(n + 100)} disabled={n >= 2000}>
          Add 100 items
        </Btn>
        <Btn kind="primary" onClick={() => setN(Math.max(n, capacity))}>Fill it</Btn>
      </div>
      <form className="row end" onSubmit={(e) => (e.preventDefault(), setAsked(probe))}>
        <Field label="Item to check" size="w-m" value={probe} onChange={(e) => setProbe(e.target.value)} />
        <Btn type="submit">Ask (BF.EXISTS)</Btn>
      </form>
      <Stats
        items={[
          ["Bits in the filter", first.bits],
          ["Bits for each item", first.hashes],
          ["Layers", f.b.layers.length],
          ["Items added", n ? `${n}: user:0 to user:${n - 1}` : "0"],
          ["Bits that are 1", pct(setBits(first) / first.bits)],
          ["Wrong yes answers in 2,000 questions", pct(f.fp), f.fp > Number(error) ? "bad" : "good"],
        ]}
      />
      <BitGrid bits={first.bits} isSet={(i) => ((first.data[i >> 3] >> (i & 7)) & 1) === 1} mark={shown} label={`The ${first.bits.toLocaleString("en-US")} bits of the filter`} />
      <div aria-live="polite">
        {asked && (
          <p className={`verdict ${answer && !wasAdded ? "no" : "ok"}`}>
            The answer for {asked} is {answer ? "1 (maybe)" : "0 (no)"}.{" "}
            {answer && !wasAdded
              ? `This is a wrong yes. Other items have set all ${first.hashes} bits.`
              : answer
                ? "The item was added, so all its bits are 1."
                : `At least one of its ${first.hashes} bits is 0, so this item was never added. This answer is always right.`}
          </p>
        )}
        {f.swallowed > 0 && <p className="verdict no">For {f.swallowed} new {f.swallowed === 1 ? "item" : "items"}, all bits were already 1. So the filter thought that it had seen {f.swallowed === 1 ? "it" : "them"} before (BF.ADD answered 0).</p>}
        {f.refused > 0 && <p className="verdict no">The filter is full. It refused {f.refused} {f.refused === 1 ? "item" : "items"}.</p>}
        {f.b.layers.length > 1 && (
          <p className="muted small">
            The filter was full, so it added a second, larger layer. The picture shows only the first one. A question now has to look at {f.b.layers.length} layers.
          </p>
        )}
      </div>
    </LabParts>
  );
}

type Op = { op: "add" | "del"; item: string };
function CuckooPanel() {
  const [capacity, setCapacity] = useState(128);
  const [b, setB] = useState<"1" | "2" | "4">("2");
  const [ops, setOps] = useState<Op[]>([]);
  const [item, setItem] = useState("user:3");
  const [asked, setAsked] = useState<string | null>(null);
  const s = useMemo(() => {
    const c: Cuckoo = cuckooNew(capacity, Number(b));
    let kicks = 0;
    let grew = 0;
    let refused = 0;
    const missing: string[] = [];
    for (const o of ops) {
      if (o.op === "add") {
        const k = cuckooAdd(c, o.item);
        if (k === -2) refused++;
        else if (k === -1) grew++;
        else kicks = k;
      } else if (!cuckooDel(c, o.item)) missing.push(o.item);
    }
    const fp = PROBES.filter((p) => cuckooExists(c, p)).length / PROBES.length;
    return { c, kicks, grew, refused, fp, missing };
  }, [capacity, b, ops]);
  const added = ops.filter((o) => o.op === "add").length;
  const add = (k: number) => setOps([...ops, ...Array.from({ length: k }, (_, i) => ({ op: "add" as const, item: `user:${added + i}` }))]);
  const mark = asked ? bucketsOf(s.c, asked) : [];
  const per = 16;
  const rows = Math.ceil(s.c.numBuckets / per);
  const w = s.c.bucketSize * 20 + 6;
  return (
    <LabParts>
      <div className="row end">
        <Range label="Items that you expect" value={capacity} min={64} max={512} step={64} onChange={(c) => (setCapacity(c), setOps([]))} />
        <Seg named label="Places in one bucket" value={b} options={[["1", "1"], ["2", "2"], ["4", "4"]]} onChange={(x) => (setB(x), setOps([]))} />
        <Btn kind="primary" onClick={() => add(10)}>
          Add 10 items
        </Btn>
        <Btn onClick={() => add(50)} disabled={added >= 2000}>
          Add 50 items
        </Btn>
      </div>
      <form className="row end" onSubmit={(e) => (e.preventDefault(), setAsked(item))}>
        <Field label="Item" size="w-m" value={item} onChange={(e) => setItem(e.target.value)} />
        <Btn type="submit">Ask (CF.EXISTS)</Btn>
        <Btn kind="danger" onClick={() => (setOps([...ops, { op: "del", item }]), setAsked(item))}>
          Delete (CF.DEL)
        </Btn>
      </form>
      <Stats
        items={[
          ["Buckets", s.c.numBuckets],
          ["Filters", s.c.filters.length],
          ["Fingerprints stored", s.c.items],
          ["Places in use", pct(s.c.items / (s.c.filters.length * s.c.numBuckets * s.c.bucketSize))],
          ["Items moved for the last add", s.kicks],
          ["Wrong yes answers in 2,000 questions", pct(s.fp)],
        ]}
      />
      <div className="scroll" tabIndex={0} aria-label="The buckets with their fingerprints">
        <svg className="plot" viewBox={`0 0 ${per * w} ${rows * 26}`} role="img" aria-label={`${s.c.numBuckets} buckets of ${s.c.bucketSize}`} style={{ minWidth: per * w * 0.9 }}>
          {Array.from(s.c.filters[0]).map((fp, i) => {
            const bk = Math.floor(i / s.c.bucketSize);
            const x = (bk % per) * w + (i % s.c.bucketSize) * 20;
            const y = Math.floor(bk / per) * 26;
            return (
              <g key={i}>
                <rect x={x} y={y} width={19} height={22} fill={mark.includes(bk) ? "var(--accent)" : fp ? "var(--memory-soft)" : "var(--panel-2)"} />
                {fp > 0 && (
                  <text x={x + 9.5} y={y + 15} textAnchor="middle" style={{ fontSize: 9, fill: mark.includes(bk) ? "var(--accent-ink)" : "var(--on-fill)" }}>
                    {fp.toString(16).padStart(2, "0")}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <div aria-live="polite">
        {asked && (
          <p className="verdict ok">
            {asked} can be only in {mark.length > 1 ? `the buckets ${mark.join(" and ")}` : `bucket ${mark[0]}`}. The answer is {cuckooExists(s.c, asked) ? "1 (maybe)" : "0 (no)"}.
          </p>
        )}
        {s.missing.length > 0 && <p className="verdict no">There was nothing to delete for {s.missing.join(", ")}.</p>}
        {s.refused > 0 && <p className="verdict no">The filter refused {s.refused} {s.refused === 1 ? "item" : "items"}, because it can&apos;t grow any more.</p>}
        {s.grew > 0 && <p className="verdict no">There was no room any more, not even after moving {s.c.maxIterations} items. So a second filter was added, and every question now has to look there too.</p>}
      </div>
    </LabParts>
  );
}
