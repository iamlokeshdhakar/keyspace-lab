"use client";
import { useState } from "react";
import { Field, LabFrame, Seg, Stats } from "@/components/ui";
import { fmtBytes } from "@/engine/sizes";
import { memory, walk, type Limit } from "@/sims/listwalk";
import { plural } from "@/lib/words";

const f = (n: number) => n.toLocaleString("en");
const LENGTHS = [["1000", "1,000 values"], ["100000", "100,000 values"], ["1000000", "1,000,000 values"]] as const;

export function ListWalkLab() {
  const [size, setSize] = useState<(typeof LENGTHS)[number][0]>("1000000");
  const [limit, setLimit] = useState<Limit>("-2");
  const [raw, setRaw] = useState("0");
  const length = Number(size);
  const typed = Number(raw.replace(/[,\s]/g, "") || NaN);
  const good = Number.isInteger(typed) && typed < length && typed >= -length;
  const index = good ? (typed < 0 ? length + typed : typed) : 0;
  const w = walk(length, index, limit);
  const m = memory(length, limit);
  const back = w.from === "back";
  const share = (w.passed / w.nodes) * 100;
  const go = (n: number) => setRaw(String(n));
  const sizeTo = (s: typeof size) => {
    setSize(s);
    if (typed >= Number(s) || typed < -Number(s)) setRaw("0");
  };
  return (
    <LabFrame id="list-walk" onReset={() => (setSize("1000000"), setLimit("-2"), setRaw("0"))}>
      <Seg label="Length of the list" value={size} onChange={sizeTo} options={LENGTHS} />
      <Seg
        label="Limit of a node"
        value={limit}
        onChange={setLimit}
        options={[
          ["-1", "Nodes of 4 KB"],
          ["-2", "Nodes of 8 KB (normal)"],
          ["-5", "Nodes of 64 KB"],
        ]}
      />
      <div className="row end">
        <Field label="Position to read (LINDEX)" size="w-m" value={raw} onChange={(e) => setRaw(e.target.value)} />
        <div className="presets" role="group" aria-label="Example positions">
          {(
            [
              ["The first value", 0],
              ["Near the front", Math.floor(length / 100)],
              ["The middle", Math.floor(length / 2) - 1],
              ["The last value", -1],
            ] as const
          ).map(([name, n]) => (
            <button key={name} type="button" onClick={() => go(n)}>
              {name}
            </button>
          ))}
        </div>
      </div>
      {!good && (
        <p className="verdict no" style={{ margin: 0 }} role="status">
          Type a whole number from 0 to {f(length - 1)}, or from -1 to -{f(length)} to count from the back. The numbers here are for position 0.
        </p>
      )}
      <div className="chain">
        <span>front</span>
        <div className="chain-t" role="img" aria-label={`Redis starts at the ${w.from} and goes past ${f(w.passed)} of ${plural(w.nodes, "node")}`}>
          <i style={{ [back ? "right" : "left"]: 0, width: `${share}%` }} />
          <b style={{ left: `${((w.node + 0.5) / w.nodes) * 100}%` }} />
        </div>
        <span>back</span>
      </div>
      <p style={{ margin: 0 }} aria-live="polite">
        <strong>
          Redis starts at the {w.from}, goes past {f(w.passed)} {w.passed === 1 ? "node" : "nodes"}, and steps over {f(w.steps)} {w.steps === 1 ? "value" : "values"} inside node {f(w.node + 1)}.
        </strong>{" "}
        <span className="muted">A list with one value in each block would have to go past {f(w.linked)} values.</span>
      </p>
      <Stats
        items={[
          ["Nodes in the list", f(w.nodes)],
          ["Values in a full node", f(w.perNode)],
          ["Steps in total", f(w.passed + w.steps)],
          ["Memory of this list", fmtBytes(m.quick), "good"],
          ["Memory with one block for each value", fmtBytes(m.linked), "bad"],
        ]}
      />
    </LabFrame>
  );
}
