"use client";
import { useState } from "react";
import { Field, LabFrame, Seg, Stats } from "@/components/ui";
import { bytes, row, search, width, type Biggest, type Look } from "@/sims/intset";

const f = (n: number) => n.toLocaleString("en");
const SIZES = [["15", "15 numbers"], ["100", "100 numbers"], ["512", "512 numbers"]] as const;
const SAYS: Record<Look["result"], string> = { same: "Found.", bigger: "The number must be further right.", smaller: "The number must be further left." };

export function RowSearchLab() {
  const [size, setSize] = useState<(typeof SIZES)[number][0]>("15");
  const [biggest, setBiggest] = useState<Biggest>("small");
  const [raw, setRaw] = useState("30");
  const r = row(Number(size), biggest);
  const typed = Number(raw.replace(/[,\s]/g, "") || NaN);
  const good = Number.isSafeInteger(typed);
  const s = search(r, good ? typed : r[0]);
  const last = s.looks[s.looks.length - 1];
  const w = width(r);
  const answer = !good
    ? "Type a whole number, for example 30."
    : s.outside
      ? `${f(typed)} is ${s.outside === "after" ? "bigger than the last number" : "smaller than the first number"}, so it can't be in the row. Redis answers 0 without a search.`
      : s.found
        ? `Redis found ${f(typed)} after ${s.looks.length} ${s.looks.length === 1 ? "look" : "looks"}. The answer is 1.`
        : `Nothing is left of the row, so ${f(typed)} isn't in it. Redis needed ${s.looks.length} looks. The answer is 0.`;
  return (
    <LabFrame id="row-search" onReset={() => (setSize("15"), setBiggest("small"), setRaw("30"))}>
      <Seg label="Members of the set" value={size} onChange={setSize} options={SIZES} />
      <Seg label="The biggest number" value={biggest} onChange={setBiggest} options={[["small", "Below 32,767"], ["medium", "One is 70,000"], ["large", "One is 5,000,000,000"]]} />
      <div className="row end">
        <Field label="Number to find (SISMEMBER)" size="w-m" value={raw} onChange={(e) => setRaw(e.target.value)} />
        <div className="presets" role="group" aria-label="Example numbers">
          {[
            ["The first", r[0]],
            ["One that is missing", 75],
            ["The last", r[r.length - 1]],
          ].map(([name, n]) => (
            <button key={name} type="button" onClick={() => setRaw(String(n))}>
              {name}
            </button>
          ))}
        </div>
      </div>
      {good && s.looks.length > 0 && (
        <ol className="looks" aria-label="The numbers that Redis looks at">
          {s.looks.map((l, i) => (
            <li key={l.at} className={l === last && s.found ? "on" : ""}>
              <span>Look {i + 1}</span>
              <span className="track" role="img" aria-label={`${f(l.to - l.from + 1)} of ${f(r.length)} numbers are left`}>
                <i style={{ left: `${(l.from / r.length) * 100}%`, width: `${((l.to - l.from + 1) / r.length) * 100}%` }} />
                <b style={{ left: `${((l.at + 0.5) / r.length) * 100}%` }} />
              </span>
              <span>
                <strong>{f(l.value)}</strong> {SAYS[l.result]}
              </span>
            </li>
          ))}
        </ol>
      )}
      <p className={good ? "" : "verdict no"} style={{ margin: 0 }} role="status">
        {answer}
      </p>
      <Stats
        items={[
          ["Numbers that Redis looked at", good ? s.looks.length : 0, "good"],
          ["Bytes for each number", w, w > 2 ? "bad" : "good"],
          ["Size of the row: 8 bytes and the numbers", `${f(bytes(r))} bytes`],
        ]}
      />
    </LabFrame>
  );
}
