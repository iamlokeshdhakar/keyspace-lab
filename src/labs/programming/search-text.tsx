"use client";
import { useState } from "react";
import { Field, LabFrame, Stats } from "@/components/ui";
import { buildIndex, DOCS, EmptyQuery, explain, nearMiss, QueryError, search, type Hit, type Used } from "@/sims/search";

export const INDEX = buildIndex();
const QUERIES = ["wireless speaker", "wireless -speaker", '"noise cancelling"', "@category:{office} key*", "@category:{sport} @category:{home}", "speaker|microphone"];

export function run(q: string): { plan: string; hits: Hit[]; used: Used[]; error: string | null; note: string | null } {
  try {
    const r = search(INDEX, q);
    const near = nearMiss(INDEX, r.plan);
    return { plan: explain(r.plan), hits: r.hits, used: r.used, error: null, note: near && `No title has the word ${near[0]}, but some have ${near[1]}. Redis finds both, because it also stores the stem of each word. This lab leaves that out.` };
  } catch (e) {
    if (e instanceof EmptyQuery) return { plan: "", hits: [], used: [], error: null, note: e.message };
    if (e instanceof QueryError) return { plan: "", hits: [], used: [], error: e.message, note: null };
    throw e;
  }
}

export function TextBench() {
  const [q, setQ] = useState(QUERIES[0]);
  const { plan, hits, used, error, note } = run(q);
  const found = new Set(hits.map((h) => h.doc));
  const scored = hits.some((h) => h.parts.length);
  return (
    <LabFrame id="search" title="Words, tags and numbers" onReset={() => setQ(QUERIES[0])}>
      <Field label="Query" value={q} maxLength={120} onChange={(e) => setQ(e.target.value)} />
      <div className="presets" role="group" aria-label="Example queries">
        {QUERIES.map((x) => (
          <button key={x} type="button" onClick={() => setQ(x)}>
            {x}
          </button>
        ))}
      </div>
      <Stats
        items={[
          ["Products found", error ? "error" : hits.length, error ? "bad" : undefined],
          ["Lists that Redis reads", used.length],
          ["Entries in these lists", used.reduce((n, u) => n + u.docs.length, 0)],
          ["Products in the index", DOCS.length],
        ]}
      />
      {(error || note) && (
        <p className={`verdict ${error ? "no" : ""}`} style={{ margin: 0 }} aria-live="polite">
          {error || note}
        </p>
      )}
      {plan && (
        <>
          <div className="lab-split">
            <div className="panel">
              <h4>{scored ? "The best score is first" : "Found, without a score"}</h4>
              <ol className="log">
                {hits.map((h) => (
                  <li key={h.doc}>
                    {scored && <span className="at">{h.score.toFixed(2)}</span>}
                    <span>
                      {DOCS[h.doc].id.slice(2)}. {DOCS[h.doc].title}, {DOCS[h.doc].price}
                      <span className="muted small"> {h.parts.map((p) => `${p.term} ${p.score.toFixed(2)}`).join(" + ")}</span>
                    </span>
                  </li>
                ))}
                {!hits.length && <li className="muted">No product fits.</li>}
              </ol>
            </div>
            <div className="panel">
              <h4>The plan, as FT.EXPLAIN shows it</h4>
              <pre className="mono small" tabIndex={0} aria-label="Plan of the query">
                {plan}
              </pre>
            </div>
          </div>
          <div className="scroll" tabIndex={0} role="group" aria-label="Table: which products are in which list">
            <table>
              <thead>
                <tr>
                  <th>List</th>
                  {DOCS.map((d) => (
                    <th key={d.id}>{d.id.slice(2)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {used.map((u) => (
                  <tr key={u.label}>
                    <td className="mono small">{u.label}</td>
                    {DOCS.map((d, i) => (
                      <td key={d.id}>{u.docs.includes(i) ? <span className="chip mem">in</span> : <span className="nil">.</span>}</td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <td>
                    <strong>Found</strong>
                  </td>
                  {DOCS.map((d, i) => (
                    <td key={d.id}>{found.has(i) ? <span className="chip ok">yes</span> : <span className="nil">.</span>}</td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <details>
            <summary>Show all ten products</summary>
            <ul className="notes">
              {DOCS.map((d) => (
                <li key={d.id}>
                  {d.id.slice(2)}. {d.title}, {d.category.replace(",", " and ")}, {d.price}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </LabFrame>
  );
}
