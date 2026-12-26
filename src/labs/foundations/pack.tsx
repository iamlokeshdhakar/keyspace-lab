"use client";
import { useState } from "react";
import { Field, LabFrame, Seg, Stats } from "@/components/ui";
import { fmtBytes } from "@/engine/sizes";
import { GROUPS, pack, place, type Group } from "@/sims/pack";

const f = (n: number) => n.toLocaleString("en");
const TOTALS = [["10000", "10,000 products"], ["1000000", "1,000,000 products"]] as const;
const NAMES: Record<Group, string> = { 1: "A key for each", 100: "100 in one hash", 500: "500 in one hash", 1000: "1,000 in one hash" };
const FORM = { string: "string", listpack: "listpack (one block)", hashtable: "hashtable" };

export function PackLab() {
  const [total, setTotal] = useState<(typeof TOTALS)[number][0]>("1000000");
  const [per, setPer] = useState<Group>(1);
  const [limit, setLimit] = useState<"512" | "1000">("512");
  const [raw, setRaw] = useState("1234");
  const rows = GROUPS.map((g) => ({ g, p: pack(Number(total), g, Number(limit)) }));
  const most = Math.max(...rows.map((r) => r.p.bytes));
  const now = rows.find((r) => r.g === per)?.p ?? rows[0].p;
  const id = Number(raw.replace(/[,\s]/g, "") || NaN);
  const good = Number.isInteger(id) && id >= 0 && id < Number(total);
  const at = good ? place(id, per) : null;
  return (
    <LabFrame id="pack" onReset={() => (setTotal("1000000"), setPer(1), setLimit("512"), setRaw("1234"))}>
      <Seg named label="Products, each with one counter" value={total} onChange={setTotal} options={TOTALS} />
      <Seg named label="How to store the counters" value={String(per)} onChange={(v) => setPer(Number(v) as Group)} options={GROUPS.map((g) => [String(g), NAMES[g]] as const)} />
      <Seg named label="Limit of a small hash (hash-max-listpack-entries)" value={limit} onChange={setLimit} options={[["512", "512 (normal)"], ["1000", "1,000"]]} />
      <ul className="packs" aria-label="Memory for each way">
        {rows.map(({ g, p }) => (
          <li key={g} className={g === per ? "on" : ""}>
            <span>{NAMES[g]}</span>
            <span className="track">
              <i style={{ width: `${(p.bytes / most) * 100}%` }} />
            </span>
            <span>{fmtBytes(p.bytes)}</span>
          </li>
        ))}
      </ul>
      <Stats
        items={[
          ["Keys", f(now.keys)],
          ["Encoding (how it is stored)", FORM[now.form]],
          ["Memory in total", fmtBytes(now.bytes), now.form === "listpack" ? "good" : "bad"],
          ["Names to compare for the last field", per === 1 ? "none" : (now.compared?.toLocaleString("en") ?? "one or a few")],
        ]}
      />
      <Field label="Number of a product" size="w-m" value={raw} onChange={(e) => setRaw(e.target.value)} />
      {!at ? (
        <p className="verdict no" style={{ margin: 0 }} role="status">
          Type a whole number from 0 to {f(Number(total) - 1)}.
        </p>
      ) : (
        <div className="wire" aria-live="polite">
          {per > 1 && (
            <div className="muted">
              {f(id)} ÷ {f(per)} = {f(at.hash)}, and the rest is {f(at.field)}
            </div>
          )}
          <div>{per === 1 ? `INCR clicks:${id}` : `HINCRBY clicks:${at.hash} ${at.field} 1`}</div>
        </div>
      )}
    </LabFrame>
  );
}
