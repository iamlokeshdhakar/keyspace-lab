"use client";
import { useState } from "react";
import { Btn, Field, LabFrame, Stats } from "@/components/ui";
import { splitArgs } from "@/engine/util";
import { jsonExec, type Cost, type Json } from "@/sims/jsondoc";

const START: Json = { name: "Ada", visits: 41, cart: { items: ["pen", "ink"], total: 12.5 }, tags: ["new"] };
const PRESETS = [
  "JSON.NUMINCRBY user:1 $.visits 1",
  "JSON.ARRAPPEND user:1 $.cart.items '\"pad\"'",
  "JSON.SET user:1 $.cart.total 19.5",
  "JSON.SET user:1 $.city '\"Oslo\"'",
  "JSON.GET user:1 $..total",
  "JSON.DEL user:1 $.tags[0]",
];

interface Entry { line: string; reply: string; error: boolean }

export function JsonLab({ variant = "" }: { variant?: string }) {
  void variant;
  const [doc, setDoc] = useState<Json | undefined>(START);
  const [line, setLine] = useState(PRESETS[0]);
  const [log, setLog] = useState<Entry[]>([]);
  const [costs, setCosts] = useState<Cost[] | null>(null);
  const run = (text: string) => {
    const argv = splitArgs(text);
    if (!argv || !argv.length) return setLog((l) => [...l, { line: text, reply: "A quote is missing.", error: true }].slice(-8));
    if (argv[1] !== undefined && argv[1] !== "user:1") return setLog((l) => [...l, { line: text, reply: "(error) This lab has only one key: user:1", error: true }].slice(-8));
    const r = jsonExec(doc, argv);
    setDoc(r.doc);
    setLog((l) => [...l, { line: text, reply: r.reply, error: r.error }].slice(-8));
    if (r.costs) setCosts(r.costs);
  };
  const reset = () => (setDoc(START), setLog([]), setCosts(null), setLine(PRESETS[0]));
  const [json, , hash] = costs ?? [];
  const most = costs ? Math.max(...costs.map((c) => c.wire)) : 1;
  return (
    <LabFrame id="json" onReset={reset}>
      <form className="row end" onSubmit={(e) => (e.preventDefault(), run(line))}>
        <Field label="Command" value={line} onChange={(e) => setLine(e.target.value)} />
        <Btn kind="primary" type="submit">
          Run the command
        </Btn>
      </form>
      <div className="presets" role="group" aria-label="Examples">
        {PRESETS.map((p) => (
          <button key={p} type="button" onClick={() => (setLine(p), run(p))}>
            {p}
          </button>
        ))}
      </div>
      <div className="lab-split">
        <div className="panel">
          <h4>The document user:1</h4>
          <pre className="wire" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{doc === undefined ? "(no key)" : JSON.stringify(doc, null, 2)}</pre>
        </div>
        <div className="panel">
          <h4>Answers</h4>
          <ol className="log" reversed aria-live="polite">
            {log.map((e, i) => (
              <li key={i}>
                <span className="mono small">{e.line}</span>
                <br />
                <span className={e.error ? "bad" : "good"} style={{ whiteSpace: "pre-wrap" }}>
                  {e.reply}
                </span>
              </li>
            )).reverse()}
          </ol>
          {!log.length && <p className="muted small">Choose one of the commands, or type your own.</p>}
        </div>
      </div>
      {costs && json && hash ? (
        <div className="panel" aria-live="polite">
          <h4>The same change, stored in three ways</h4>
          <div className="scroll" tabIndex={0} aria-label="Cost of the change as JSON, string and hash">
            <table>
              <thead>
                <tr>
                  <th>Stored as</th>
                  <th>Commands</th>
                  <th>Bytes sent and received</th>
                                    <th>Bytes for the log file</th>
                </tr>
              </thead>
              <tbody>
                {costs.map((c) => (
                  <tr key={c.label}>
                    <td>{c.label}</td>
                    <td className="mono small">{c.commands.join(" ; ")}</td>
                    <td>{c.wire}</td>
                                        <td>{c.logged}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="bars" style={{ marginTop: 12 }}>
            {costs.map((c) => (
              <div key={c.label} className="bar">
                <span>{c.label}</span>
                <span className="t">
                  <i style={{ width: `${(100 * c.wire) / most}%` }} />
                </span>
                <span className="v">{c.wire} B</span>
              </div>
            ))}
          </div>
          <Stats
            items={[
              ["Bytes for a string, compared with JSON", `${(costs[1].wire / json.wire).toFixed(1)} times`],
              ["Bytes for a hash, compared with JSON", `${(hash.wire / json.wire).toFixed(1)} times`],
              ["Commands for the hash", hash.commands.length],
            ]}
          />
        </div>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>
          After a change, the lab shows here what the same change costs if the document is a string or a hash.
        </p>
      )}
    </LabFrame>
  );
}
