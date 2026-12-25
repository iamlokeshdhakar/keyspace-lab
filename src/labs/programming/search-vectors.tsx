"use client";
import { useState } from "react";
import { Field, LabFrame, Pick, Range, Seg, Stats } from "@/components/ui";
import { DOCS, knn, l2, rrf, type Doc, type FilterMode } from "@/sims/search";
import { run } from "./search-text";

type At = [number, number];
const X = (x: number) => 26 + x * 330;
const Y = (y: number) => 296 - y * 268;
/** Names that stand above or below their point, because there is no room beside it. */
const AWAY: Record<string, number> = { "p:6": 19, "p:7": -12 };

/** The products as points, and lines from the question to those that were found. */
function ProductMap({ at, found, pass = () => true }: { at: At; found: number[]; pass?: (d: Doc) => boolean }) {
  return (
    <svg className="plot" viewBox="0 0 380 324" role="img" style={{ maxWidth: 540 }} aria-label={`Map of ten products. Found: ${found.map((i) => DOCS[i].short).join(", ") || "nothing"}.`}>
      <rect x="0.5" y="0.5" width="379" height="323" fill="none" stroke="var(--line-strong)" />
      <text x="26" y="317">quiet</text>
      <text x="370" y="317" textAnchor="end">loud</text>
      <text x="14" y="290" transform="rotate(-90 14 290)">indoors</text>
      <text x="14" y="24" textAnchor="end" transform="rotate(-90 14 24)">outdoors</text>
      {found.map((i) => (
        <line key={i} x1={X(at[0])} y1={Y(at[1])} x2={X(DOCS[i].vec[0])} y2={Y(DOCS[i].vec[1])} stroke="var(--accent)" strokeWidth="2" />
      ))}
      {DOCS.map((d, i) => {
        const right = d.vec[0] > 0.68;
        return (
          <g key={d.id} opacity={pass(d) ? 1 : 0.4}>
            <circle cx={X(d.vec[0])} cy={Y(d.vec[1])} r="6" fill={found.includes(i) ? "var(--accent)" : "var(--memory-soft)"} stroke="var(--line-strong)" />
            <text x={X(d.vec[0]) + (AWAY[d.id] ? 0 : right ? -10 : 10)} y={Y(d.vec[1]) + (AWAY[d.id] ?? 4)} textAnchor={AWAY[d.id] ? "middle" : right ? "end" : undefined}>
              {d.short}
            </text>
          </g>
        );
      })}
      <path d={`M${X(at[0]) - 9} ${Y(at[1])}h18m-9 -9v18`} stroke="var(--ink)" strokeWidth="3" />
    </svg>
  );
}

const MODES: [FilterMode, string][] = [
  ["adhoc", "Filter first, then measure"],
  ["batches", "Nearest first, in batches"],
  ["after", "Filter in your program"],
];
const CATEGORIES = ["any", "audio", "office", "home", "sport"];

export function VectorBench() {
  const [at, setAt] = useState<At>([0.3, 0.3]);
  const [k, setK] = useState(3);
  const [cat, setCat] = useState("any");
  const [max, setMax] = useState(250);
  const [mode, setMode] = useState<FilterMode>("adhoc");
  const pass = (d: Doc) => (cat === "any" || d.category.split(",").includes(cat)) && d.price <= max;
  const r = knn(DOCS, at, k, pass, mode);
  const passing = DOCS.filter(pass).length;
  const wanted = Math.min(k, passing);
  const missing = wanted - r.found.length;
  const reset = () => (setAt([0.3, 0.3]), setK(3), setCat("any"), setMax(250), setMode("adhoc"));
  return (
    <LabFrame id="search" title="The nearest products, with a filter" onReset={reset}>
      <div className="row">
        <Range label="Your question: from quiet to loud" value={at[0]} min={0} max={1} step={0.02} onChange={(x) => setAt([x, at[1]])} />
        <Range label="Your question: from indoors to outdoors" value={at[1]} min={0} max={1} step={0.02} onChange={(y) => setAt([at[0], y])} />
      </div>
      <div className="row end">
        <Range label="How many (K)" value={k} min={1} max={6} onChange={setK} />
        <Range label="Price up to" value={max} min={40} max={250} step={10} onChange={setMax} />
        <Pick label="Category" size="w-s" value={cat} options={CATEGORIES} onChange={setCat} />
      </div>
      <Seg label="Where the filter works" named value={mode} options={MODES} onChange={setMode} />
      <Stats
        items={[
          ["Asked for", k],
          ["Found", r.found.length, missing ? "bad" : "good"],
          ["Pass the filter", passing],
          ["Distances calculated", r.distances],
          ["Batches", r.batches.length || "none"],
        ]}
      />
      <p style={{ margin: 0 }} className={`verdict ${missing ? "no" : "ok"}`} aria-live="polite">
        {missing
          ? `${missing} ${missing === 1 ? "product is" : "products are"} missing. The ${k} nearest were chosen first, and then your program threw away those that don't fit.`
          : passing < k
            ? `Only ${passing} ${passing === 1 ? "product fits" : "products fit"} the filter, and Redis found ${passing === 1 ? "it" : "all of them"}.`
            : `Redis found ${k} that fit, and they are the nearest ones.`}
      </p>
      <ProductMap at={at} found={r.found} pass={pass} />
      <div className="panel">
          <h4>Found, with the distance</h4>
          <ol className="log">
            {r.found.map((i) => (
              <li key={i}>
                <span className="at">{l2(DOCS[i].vec, at).toFixed(3)}</span>
                <span>
                  {DOCS[i].title}, {DOCS[i].price}
                </span>
              </li>
            ))}
            {!r.found.length && <li className="muted">Nothing.</li>}
          </ol>
      </div>
    </LabFrame>
  );
}

const MEANINGS: [string, At][] = [
  ["quiet, for indoors", [0.2, 0.2]],
  ["against noise", [0.2, 0.4]],
  ["loud, for outdoors", [0.7, 0.9]],
];

export function HybridBench() {
  const [word, setWord] = useState("wireless");
  const [meaning, setMeaning] = useState(MEANINGS[0][0]);
  const [k, setK] = useState(4);
  const at = MEANINGS.find((m) => m[0] === meaning)![1];
  const typed = run(word);
  const text = typed.hits.map((h) => h.doc);
  const near = knn(DOCS, at, k, () => true, "adhoc").found;
  const fused = rrf([text, near]);
  const share = (r: number | null) => (r === null ? "not in the list" : `1/(60+${r})`);
  return (
    <LabFrame id="search" title="Two searches, one list" onReset={() => (setWord("wireless"), setMeaning(MEANINGS[0][0]), setK(4))}>
      <div className="row end">
        <Field label="Words" size="w-m" value={word} maxLength={40} onChange={(e) => setWord(e.target.value)} />
        <Pick label="Meaning of the question" value={meaning} options={MEANINGS.map((m) => m[0])} onChange={setMeaning} />
        <Range label="Nearest products to take (K)" value={k} min={1} max={10} onChange={setK} />
      </div>
      {(typed.error || typed.note) && (
        <p className={`verdict ${typed.error ? "no" : ""}`} style={{ margin: 0 }} aria-live="polite">
          {typed.error || typed.note}
        </p>
      )}
      <Stats
        items={[
          ["Found by words", text.length],
          ["Found by meaning", near.length],
          ["In both lists", text.filter((d) => near.includes(d)).length],
          ["In the new list", fused.length],
        ]}
      />
      <div className="lab-split">
        <div className="panel">
          <h4>List 1: by words</h4>
          <ol className="log">
            {text.map((d, i) => (
              <li key={d}>
                <span className="at">{i + 1}</span>
                <span>{DOCS[d].short}</span>
              </li>
            ))}
          </ol>
          {!text.length && <p className="muted">No product has these words.</p>}
        </div>
        <div className="panel">
          <h4>List 2: by meaning</h4>
          <ol className="log">
            {near.map((d, i) => (
              <li key={d}>
                <span className="at">{i + 1}</span>
                <span>{DOCS[d].short}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      <h4 style={{ margin: 0 }}>The new list</h4>
      <div className="scroll" tabIndex={0} role="group" aria-label="Table: the new list">
        <table>
          <thead>
            <tr>
              <th>Place</th>
              <th>Product</th>
              <th>From list 1</th>
              <th>From list 2</th>
              <th>Together</th>
            </tr>
          </thead>
          <tbody>
            {fused.map((x, i) => (
              <tr key={x.doc}>
                <td>{i + 1}</td>
                <td>{DOCS[x.doc].short}</td>
                <td className={x.ranks[0] ? "mono" : "muted"}>{share(x.ranks[0])}</td>
                <td className={x.ranks[1] ? "mono" : "muted"}>{share(x.ranks[1])}</td>
                <td className="mono">{x.score.toFixed(4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary>Show the map for list 2</summary>
        <ProductMap at={at} found={near} />
      </details>
    </LabFrame>
  );
}
