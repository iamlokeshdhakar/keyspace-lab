"use client";
import { useState } from "react";
import { Btn, Field, LabFrame, Seg, Stats } from "@/components/ui";
import { show } from "@/components/views";
import { MiniRedis } from "@/engine/redis";
import { formatReply } from "@/engine/reply";
import { q } from "@/lib/useRedis";

const GUESTS = { tea: "ana ben cleo", cake: "ben cleo dev", ill: "" };
const NUMBERS = { tea: "1 2 3", cake: "2 3 4 5", ill: "" };
type Name = keyof typeof GUESTS;
const NAMES: Name[] = ["tea", "cake", "ill"];
const MAX = 12;
type Op = "SINTER" | "SUNION" | "SDIFF";
const WHY: Record<Op, string> = {
  SINTER: "A member is in the answer if it is in every set.",
  SUNION: "A member is in the answer if it is in at least one set. It comes only once.",
  SDIFF: "A member is in the answer if it is in the first set and in none of the others.",
};
const words = (s: string) => [...new Set(s.split(/[\s,]+/).filter(Boolean))].slice(0, MAX);

/** Up to three small sets that the reader types, and what is in all, in any, or only in the first. */
export function SetMix() {
  const [typed, setTyped] = useState<Record<Name, string>>(GUESTS);
  const [op, setOp] = useState<Op>("SINTER");
  const [first, setFirst] = useState<"tea" | "cake">("tea");
  const sets = Object.fromEntries(NAMES.map((n) => [n, words(typed[n])])) as Record<Name, string[]>;
  const order: Name[] = [first, first === "tea" ? "cake" : "tea", ...(sets.ill.length ? (["ill"] as const) : [])];
  const r = new MiniRedis({ now: () => 0 });
  for (const n of order) if (sets[n].length) r.exec(`SADD ${n} ${sets[n].map(q).join(" ")}`);
  const line = `${op} ${order.join(" ")}`;
  const res = r.exec(line);
  const answer = res.reply.t === "array" || res.reply.t === "set" ? res.reply.v.map((x) => (x.t === "bulk" ? x.v : "")) : [];
  r.exec(`${op}STORE result ${order.join(" ")}`);
  const form = (n: string) => r.db.get(n)?.value.enc ?? "no key";
  const all = [...new Set(order.flatMap((n) => sets[n]))].sort((a, b) => Number(a) - Number(b) || (a < b ? -1 : 1));
  return (
    <LabFrame id="set" title="Combine two or three sets" onReset={() => (setTyped(GUESTS), setOp("SINTER"), setFirst("tea"))}>
      <div className="row end">
        {NAMES.map((n) => (
          <Field key={n} label={n === "ill" ? "ill (may be empty)" : n} value={typed[n]} maxLength={200} onChange={(e) => setTyped({ ...typed, [n]: e.target.value })} />
        ))}
      </div>
      <div className="row">
        <Btn onClick={() => setTyped({ ...typed, ill: "ben" })}>Ben is ill</Btn>
        <Btn onClick={() => setTyped(NUMBERS)}>Use numbers and not names</Btn>
      </div>
      <Seg label="Question" value={op} onChange={setOp} options={[["SINTER", "In all sets (SINTER)"], ["SUNION", "In any set (SUNION)"], ["SDIFF", "Only in the first (SDIFF)"]]} />
      <Seg label="First set" value={first} onChange={setFirst} options={[["tea", "tea first"], ["cake", "cake first"]]} />
      <div className="wire" aria-live="polite">
        <div>
          <span className="muted">&gt; </span>
          {line}
        </div>
        <div style={{ whiteSpace: "pre-wrap" }}>{formatReply(res.reply)}</div>
      </div>
      <p style={{ margin: 0 }}>{WHY[op]}</p>
      {all.length > 0 && (
        <div className="scroll">
          <table className="mix">
            <thead>
              <tr>
                <th>Member</th>
                {order.map((n) => (
                  <th key={n}>{n}</th>
                ))}
                <th>Answer</th>
              </tr>
            </thead>
            <tbody>
              {all.map((m) => (
                <tr key={m} className={answer.includes(m) ? "on" : ""}>
                  <td className="mono">{show(m, 16)}</td>
                  {order.map((n) => (
                    <td key={n}>{sets[n].includes(m) ? "yes" : <span className="muted">no</span>}</td>
                  ))}
                  <td>{answer.includes(m) ? <strong>yes</strong> : <span className="muted">no</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Stats items={[...order.map((n): [string, string] => [`Encoding of ${n}`, form(n)]), ["Encoding of the answer, if you save it", form("result")]]} />
    </LabFrame>
  );
}
