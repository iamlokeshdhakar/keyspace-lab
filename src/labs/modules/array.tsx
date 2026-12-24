"use client";
import { useMemo, useState } from "react";
import { Btn, Field, LabFrame, LabParts, Log, Range, Seg, Stats } from "@/components/ui";
import { kvobjBase, fmtBytes } from "@/engine/sizes";
import { makeRng } from "@/engine/util";
import { versionTitle } from "./title";
import { arClone, arCount, arDel, arEntries, arLastItems, arLen, arMemory, arNew, arRing, arSet, hashMemory, listMemory, type Arr } from "@/sims/sparsearray";

type Entry = { text: string; kind: "info" | "good" | "bad" };
const KEY = "arr";

export function ArrayLab({ variant = "" }: { variant?: string }) {
  const [key, setKey] = useState(0);
  const Body = variant === "memory" ? MemoryBench : variant === "ring" ? RingBench : SliceBench;
  return (
    <LabFrame inside id="array" title={versionTitle("array", variant)} onReset={() => setKey((k) => k + 1)}>
      <Body key={key} />
    </LabFrame>
  );
}

function SliceBench() {
  const [size, setSize] = useState<"256" | "1024" | "4096">("256");
  const [ar, setAr] = useState<Arr>(() => arNew(256));
  const [idx, setIdx] = useState("40");
  const [log, setLog] = useState<Entry[]>([]);
  const change = (f: (a: Arr) => string[]) => {
    const a = arClone(ar);
    const notes = f(a).filter(Boolean);
    setAr(a);
    if (notes.length) setLog((l) => [...l, ...notes.slice(-4).map((text) => ({ text, kind: "info" as const }))].slice(-20));
  };
  const i = Math.max(0, Math.floor(Number(idx) || 0));
  const m = arMemory(ar);
  const slices = [...ar.slices].sort(([a], [b]) => a - b).slice(0, 12);
  return (
    <LabParts>
      <div className="row end">
        <Seg named label="Places in one slice (array-slice-size)" value={size} options={[["256", "256"], ["1024", "1024"], ["4096", "4096"]]} onChange={(s) => (setSize(s), setAr(arNew(Number(s))), setLog([]))} />
        <Field label="Position" size="w-m" inputMode="numeric" value={idx} onChange={(e) => setIdx(e.target.value)} />
        <Btn kind="primary" onClick={() => change((a) => [arSet(a, i, `v${i}`)])}>
          Store a value (ARSET)
        </Btn>
        <Btn onClick={() => change((a) => [arDel(a, i) ?? `There is nothing at position ${i}.`])}>Delete (ARDEL)</Btn>
      </div>
      <div className="row">
        <Btn onClick={() => change((a) => Array.from({ length: 16 }, (_, k) => arSet(a, i + k, `v${i + k}`)))}>Store 16 side by side</Btn>
        <Btn onClick={() => change((a) => Array.from({ length: 8 }, (_, k) => arSet(a, i + k * 1000, `v${k}`)))}>Store 8, each 1,000 apart</Btn>
        <Btn onClick={() => change((a) => arEntries(a).filter((_, k) => k % 2 === 0).map(([x]) => arDel(a, x) ?? ""))}>Delete every second value</Btn>
      </div>
      <Stats
        items={[
          ["Last position + 1 (ARLEN)", arLen(ar).toLocaleString("en-US")],
          ["Values (ARCOUNT)", arCount(ar)],
          ["Slices", `${m.sparse} sparse, ${m.dense} dense`],
          ["Memory", fmtBytes(m.total)],
        ]}
      />
      <div className="panel">
        <h4>The slices. Each one is for {ar.sliceSize.toLocaleString("en-US")} positions</h4>
        {!slices.length && <p className="muted small">The array is empty. Store a value.</p>}
        {slices.map(([sid, s]) => {
          const cells = s.enc === "sparse" ? s.offs : s.items.flatMap((v, k) => (v === null ? [] : [s.offset + k]));
          const scale = 560 / ar.sliceSize;
          return (
            <div key={sid} style={{ marginBottom: 8 }}>
              <span className="small">
                Slice {sid} (positions {sid * ar.sliceSize} to {(sid + 1) * ar.sliceSize - 1}): <b>{s.enc}</b>, {cells.length} {cells.length === 1 ? "value" : "values"},{" "}
                {s.enc === "sparse" ? `with room for ${s.cap}` : `with ${s.win} places from position ${sid * ar.sliceSize + s.offset}`}
              </span>
              <svg className="plot" viewBox="0 0 560 16" role="img" aria-label={`Slice ${sid}, ${s.enc}`} style={{ maxWidth: 560 }}>
                <rect x={0} y={4} width={560} height={8} fill="var(--panel-2)" />
                {s.enc === "dense" && <rect x={s.offset * scale} y={2} width={Math.max(2, s.win * scale)} height={12} fill="var(--memory-soft)" />}
                {cells.map((c) => (
                  <rect key={c} x={c * scale} y={0} width={Math.max(1.5, scale)} height={16} fill="var(--accent)" />
                ))}
              </svg>
            </div>
          );
        })}
      </div>
      <Log entries={log} />
    </LabParts>
  );
}

type Pattern = "run" | "tenth" | "scattered";
function placeAt(p: Pattern, n: number): number[] {
  if (p === "run") return Array.from({ length: n }, (_, k) => k);
  if (p === "tenth") return Array.from({ length: n }, (_, k) => k * 10);
  const rng = makeRng(n);
  return [...new Set(Array.from({ length: n }, () => Math.floor(rng() * 1_000_000)))].sort((a, b) => a - b);
}

function MemoryBench() {
  const [pattern, setPattern] = useState<Pattern>("run");
  const [n, setN] = useState(1000);
  const [value, setValue] = useState<"int" | "text">("int");
  const r = useMemo(() => {
    const a = arNew();
    for (const k of placeAt(pattern, n)) arSet(a, k, value === "int" ? String(k * 7) : `reading-${k}`);
    const pairs = arEntries(a);
    const base = kvobjBase(KEY.length, false);
    return { a, array: arMemory(a).total + base, hash: hashMemory(pairs, KEY), list: listMemory(pairs, KEY), len: arLen(a) };
  }, [pattern, n, value]);
  const rows: [string, number][] = [["Array", r.array], ["Hash: the position is the field", r.hash], ["List: empty texts in the gaps", r.list]];
  const most = Math.max(...rows.map(([, b]) => b));
  const best = rows.reduce((x, y) => (y[1] < x[1] ? y : x));
  return (
    <LabParts>
      <div className="row end">
        <Seg named label="Positions of the values" value={pattern} options={[["run", "Side by side"], ["tenth", "Every 10th"], ["scattered", "Random, up to 1,000,000"]]} onChange={setPattern} />
        <Seg named label="Kind of value" value={value} options={[["int", "Numbers"], ["text", "Text"]]} onChange={setValue} />
        <Range label="How many values" value={n} min={10} max={5000} step={10} onChange={setN} />
      </div>
      <Stats
        items={[
          ["Values", arCount(r.a)],
          ["Last position + 1 (ARLEN)", r.len.toLocaleString("en-US")],
          ["Slices", `${arMemory(r.a).sparse} sparse, ${arMemory(r.a).dense} dense`],
          ["Smallest", best[0]],
        ]}
      />
      <div className="bars" aria-live="polite">
        {rows.map(([label, b]) => (
          <div key={label} className="bar wide">
            <span>{label}</span>
            <span className="t">
              <i style={{ width: `${(100 * b) / most}%` }} />
            </span>
            <span className="v">{fmtBytes(b)}</span>
          </div>
        ))}
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        A list can&apos;t have gaps. So your program has to store {Math.max(0, r.len - arCount(r.a)).toLocaleString("en-US")} empty texts here. A hash stores every position as the name of a field.
      </p>
    </LabParts>
  );
}

function RingBench() {
  const [size, setSize] = useState(5);
  const [ar, setAr] = useState<Arr>(() => arNew());
  const [writes, setWrites] = useState(0);
  const write = (k: number) => {
    const a = arClone(ar);
    for (let j = 0; j < k; j++) arRing(a, size, `t${writes + j}`);
    setAr(a);
    setWrites(writes + k);
  };
  const next = ar.insertIdx === null ? 0 : (ar.insertIdx + 1) % size;
  return (
    <LabParts>
      <div className="row end">
        <Range label="Places in the ring" value={size} min={3} max={12} onChange={(s) => (setSize(s), setAr(arNew()), setWrites(0))} />
        <Btn kind="primary" onClick={() => write(1)}>
          Store t{writes} (ARRING)
        </Btn>
        <Btn onClick={() => write(size + 2)}>Store {size + 2} more</Btn>
      </div>
      <div className="chips" role="group" aria-label="Places in the ring">
        {Array.from({ length: size }, (_, k) => {
          const v = ar.slices.size ? arEntries(ar).find(([x]) => x === k)?.[1] : undefined;
          return (
            <span key={k} className={`chip ${k === ar.insertIdx ? "mem" : ""}`}>
              [{k}] {v ?? "empty"}
              {k === next ? " (next)" : ""}
            </span>
          );
        })}
      </div>
      <Stats
        items={[
          ["Values stored so far", writes],
          ["Values in the array now", arCount(ar)],
          ["Old values overwritten", Math.max(0, writes - size)],
          ["Memory", fmtBytes(arMemory(ar).total)],
        ]}
      />
      <p className="wire" aria-live="polite" style={{ margin: 0 }}>
        &gt; ARLASTITEMS readings 3<br />{arLastItems(ar, 3, size).join(", ") || "(empty array)"}
      </p>
    </LabParts>
  );
}
