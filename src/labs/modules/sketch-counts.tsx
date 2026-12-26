"use client";
import { useMemo, useState } from "react";
import { Btn, LabParts, Range, Seg, Stats } from "@/components/ui";
import { makeRng } from "@/engine/util";
import { cmsIncr, cmsNew, cmsQuery, topkAdd, topkList, topkNew, trueCounts, zipfStream } from "@/sims/sketch";
import { plural } from "@/lib/words";

/** One seeded stream of up to 20,000 events over 500 items, the first few far more frequent. */
const STREAM = zipfStream(20000, 500, makeRng(2026));
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;

export function CmsPanel() {
  const [width, setWidth] = useState(100);
  const [depth, setDepth] = useState(4);
  const [n, setN] = useState(1000);
  const r = useMemo(() => {
    const c = cmsNew(width, depth);
    const events = STREAM.slice(0, n);
    for (const e of events) cmsIncr(c, e);
    const truth = trueCounts(events);
    const rows = [...truth].map(([item, t]) => ({ item, t, est: cmsQuery(c, item) }));
    const bound = (2 * n) / width;
    const within = rows.filter((x) => x.est - x.t <= bound).length / rows.length;
    const rare = rows.filter((x) => x.t <= 2);
    return { c, rows: rows.sort((a, b) => b.t - a.t), bound, within, rareOver: rare.length ? rare.reduce((s, x) => s + x.est - x.t, 0) / rare.length : 0, max: Math.max(...c.cells) };
  }, [width, depth, n]);
  const cell = Math.max(2, Math.floor(560 / width));
  return (
    <LabParts>
      <div className="row end">
        <Range label="Counters in one row (width)" value={width} min={20} max={400} step={20} onChange={setWidth} />
        <Range label="Rows (depth)" value={depth} min={1} max={8} onChange={setDepth} />
      </div>
      <div className="row">
        <Btn kind="primary" onClick={() => setN(Math.min(20000, n + 1000))} disabled={n >= 20000}>
          Add 1,000 events
        </Btn>
        <Btn onClick={() => setN(1000)}>Back to 1,000</Btn>
      </div>
      <Stats
        items={[
          ["Events so far", n.toLocaleString("en-US")],
          ["Memory for the counters", `${(width * depth * 4).toLocaleString("en-US")} B`],
          ["Too high by at most, usually", r.bound.toFixed(0)],
          ["Items for which this is true", pct(r.within), r.within >= 1 - 0.5 ** depth ? "good" : "bad"],
          ["Rare items are too high by, on average", r.rareOver.toFixed(1)],
        ]}
      />
      <div className="scroll" tabIndex={0} aria-label="The counters. A stronger colour means a larger number">
        <svg className="plot" viewBox={`0 0 ${width * cell} ${depth * 14}`} role="img" aria-label={`${plural(depth, "row")} of ${width} counters`} style={{ maxWidth: 600 }}>
          {Array.from(r.c.cells).map((v, i) => (
            <rect key={i} x={(i % width) * cell} y={Math.floor(i / width) * 14} width={cell - 1} height={12} fill="var(--memory)" opacity={v ? 0.15 + (0.85 * Math.log(1 + v)) / Math.log(1 + r.max) : 0.05} />
          ))}
        </svg>
      </div>
      <div className="scroll" tabIndex={0} aria-label="True and estimated counts">
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th>Real number</th>
              <th>Answer (CMS.QUERY)</th>
              <th>Too high by</th>
            </tr>
          </thead>
          <tbody>
            {[...r.rows.slice(0, 5), ...r.rows.slice(-3)].map((x) => (
              <tr key={x.item}>
                <td className="mono">{x.item}</td>
                <td>{x.t}</td>
                <td>{x.est}</td>
                <td className={x.est - x.t > r.bound ? "bad" : undefined}>{x.est - x.t}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small" aria-live="polite" style={{ margin: 0 }}>
        The answer is the smallest of {depth} {depth === 1 ? "counter" : "counters"}, one from each row. It is never too low. The first five items in the table are the most frequent ones. The last three were seen only once.
      </p>
    </LabParts>
  );
}

export function TopKPanel() {
  const [k, setK] = useState(5);
  const [width, setWidth] = useState(8);
  const [decay, setDecay] = useState<"0.9" | "0.99">("0.9");
  const [n, setN] = useState(1000);
  const r = useMemo(() => {
    const t = topkNew(k, width, 7, Number(decay));
    const rng = makeRng(17);
    const events = STREAM.slice(0, n);
    const expelled: string[] = [];
    for (const e of events) {
      const out = topkAdd(t, e, rng);
      if (out) expelled.push(out);
    }
    const truth = [...trueCounts(events)].sort((a, b) => b[1] - a[1]);
    const list = topkList(t);
    const top = new Set(truth.slice(0, k).map(([i]) => i));
    return { list, truth: new Map(truth), topTrue: truth.slice(0, k), hits: list.filter((x) => top.has(x.item)).length, expelled };
  }, [k, width, decay, n]);
  return (
    <LabParts>
      <div className="row end">
        <Range label="How many to find (k)" value={k} min={3} max={10} onChange={setK} />
        <Range label="Places in one row (width)" value={width} min={4} max={64} step={4} onChange={setWidth} />
        <Seg named label="How fast small numbers shrink (decay)" value={decay} options={[["0.9", "0.9: fast"], ["0.99", "0.99: slower"]]} onChange={setDecay} />
      </div>
      <div className="row">
        <Btn kind="primary" onClick={() => setN(Math.min(20000, n + 1000))} disabled={n >= 20000}>
          Add 1,000 events
        </Btn>
        <Btn onClick={() => setN(1000)}>Back to 1,000</Btn>
      </div>
      <Stats
        items={[
          ["Events so far", n.toLocaleString("en-US")],
          ["Found of the real top list", `${r.hits} of ${k}`, r.hits === k ? "good" : "bad"],
          ["Items that lost their place in the list", r.expelled.length],
          ["Places in all 7 rows", 7 * width],
        ]}
      />
      <div className="cols2">
        <div className="panel">
          <h4>What Redis says (TOPK.LIST)</h4>
          <ol className="notes">
            {r.list.map((x) => (
              <li key={x.item}>
                <span className="mono">{x.item}</span> {x.count.toLocaleString("en-US")} (really {(r.truth.get(x.item) ?? 0).toLocaleString("en-US")})
              </li>
            ))}
          </ol>
        </div>
        <div className="panel">
          <h4>The real top {k}</h4>
          <ol className="notes">
            {r.topTrue.map(([i, c]) => (
              <li key={i}>
                <span className="mono">{i}</span> {c}
              </li>
            ))}
          </ol>
        </div>
      </div>
      <p className="muted small" aria-live="polite" style={{ margin: 0 }}>
        The numbers can be a little too low, because items that share a place make each other smaller.
      </p>
    </LabParts>
  );
}
