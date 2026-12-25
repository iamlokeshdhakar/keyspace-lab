"use client";
import { useReducer } from "react";
import { Btn, LabFrame, Log, Stats } from "@/components/ui";
import { CHANGED, entries, find, garbage, indexReducer, initIndex, NEW, OTHER, percentIndexed } from "@/sims/searchindex";

export function IndexBench() {
  const [s, go] = useReducer(indexReducer, undefined, initIndex);
  const gone = new Set(s.table.filter((r) => r.gone).map((r) => r.n));
  const found = find(s, "wireless");
  const old = garbage(s);
  return (
    <LabFrame id="search" title="An index that follows your keys" onReset={() => go({ type: "reset" })}>
      <div className="row">
        <Btn kind="primary" onClick={() => go({ type: "create" })} disabled={s.created}>
          FT.CREATE
        </Btn>
        <Btn onClick={() => go({ type: "scan" })} disabled={!s.waiting.length}>
          Scan one old key
        </Btn>
      </div>
      <div className="row" role="group" aria-label="Commands of your program">
        <Btn onClick={() => go({ type: "set", product: NEW })}>HSET p:4 (new)</Btn>
        <Btn onClick={() => go({ type: "set", product: CHANGED })}>HSET p:2 (change)</Btn>
        <Btn onClick={() => go({ type: "set", product: OTHER })}>HSET user:1</Btn>
        <Btn onClick={() => go({ type: "del", key: "p:1" })}>DEL p:1</Btn>
        <Btn onClick={() => go({ type: "gc" })} disabled={!s.created}>
          Clean up
        </Btn>
      </div>
      <Stats
        items={[
          ["Old keys still to read", s.waiting.length, s.waiting.length ? "bad" : undefined],
          ["percent_indexed", s.created ? percentIndexed(s).toFixed(2) : "no index"],
          ["Entries in all lists", entries(s)],
          ["Entries of deleted documents", old, old ? "bad" : undefined],
        ]}
      />
      <p className="mono" style={{ margin: 0 }} aria-live="polite">
        FT.SEARCH idx wireless: {s.created ? found.join(", ") || "nothing" : "there is no index"}
      </p>
      <div className="lab-split">
        <div className="panel">
          <h4>The hashes in Redis</h4>
          <ul className="notes">
            {s.hashes.map((h) => (
              <li key={h.key}>
                <span className="mono">{h.key}</span> {h.title}, <span className="muted">{h.category}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="panel">
          <h4>The number of each document</h4>
          {s.table.length ? (
            <ul className="notes">
              {s.table.map((r) => (
                <li key={r.n}>
                  {r.n} is <span className="mono">{r.key}</span>
                  {r.gone ? ", marked as deleted" : ""}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small" style={{ margin: 0 }}>
              No document has a number yet.
            </p>
          )}
        </div>
      </div>
      <div className="scroll" tabIndex={0} role="group" aria-label="The lists of the index">
        <table>
          <thead>
            <tr>
              <th>Word or {"{tag}"}</th>
              <th>Numbers in its list</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(s.lists).map(([w, ns]) => (
              <tr key={w}>
                <td className="mono">{w}</td>
                <td>
                  <span className="row">
                    {ns.map((n) => (
                      <span key={n} className={`chip ${gone.has(n) ? "bad" : "mem"}`}>
                        {gone.has(n) ? `${n} old` : n}
                      </span>
                    ))}
                  </span>
                </td>
              </tr>
            ))}
            {!Object.keys(s.lists).length && (
              <tr>
                <td colSpan={2} className="muted">
                  {s.created ? "The lists are empty." : "Press FT.CREATE to make the index."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Log entries={s.log} />
    </LabFrame>
  );
}
