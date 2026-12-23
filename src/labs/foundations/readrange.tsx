"use client";
import { useState } from "react";
import { Btn, Field, LabFrame, Seg, Stats } from "@/components/ui";
import { MiniRedis } from "@/engine/redis";
import { formatReply } from "@/engine/reply";

const PLAYERS: [number, string][] = [[5200, "ana"], [4950, "bo"], [4820, "chen"], [4700, "dev"], [4650, "eli"], [4300, "fay"], [4100, "gus"], [3900, "hana"]];
const ZED: [number, string] = [5000, "zed"];
interface Ask {
  by: "place" | "score";
  rev: "yes" | "no";
  from: string;
  to: string;
  most: string;
}
const TOP: Ask = { by: "place", rev: "yes", from: "0", to: "2", most: "" };
const PRESETS: [string, Ask][] = [
  ["Page 1", TOP],
  ["Page 2 by place", { by: "place", rev: "yes", from: "3", to: "5", most: "" }],
  ["Page 2 by score", { by: "score", rev: "yes", from: "(4820", to: "-inf", most: "3" }],
  ["4100 to 4700 points", { by: "score", rev: "no", from: "4100", to: "4700", most: "" }],
];
const same = (a: Ask, b: Ask) => (Object.keys(a) as (keyof Ask)[]).every((k) => a[k] === b[k]);

/** One ZRANGE, put together from its parts, and the members that it reads. */
export function ReadRangeLab() {
  const [ask, setAsk] = useState<Ask>(TOP);
  const [zed, setZed] = useState(false);
  const set = (p: Partial<Ask>) => setAsk({ ...ask, ...p });
  const r = new MiniRedis({ now: () => 0 });
  const players = zed ? [...PLAYERS, ZED] : PLAYERS;
  for (const [s, e] of players) r.call(["ZADD", "board", String(s), e]);
  const word = (s: string) => s.trim().split(/\s+/)[0] || '""';
  const limit = ask.by === "score" && ask.most.trim() ? ["LIMIT", "0", word(ask.most)] : [];
  const line = ["ZRANGE", "board", word(ask.from), word(ask.to), ...(ask.by === "score" ? ["BYSCORE"] : []), ...(ask.rev === "yes" ? ["REV"] : []), ...limit].join(" ");
  const reply = r.exec(line).reply;
  const got = reply.t === "array" ? reply.v.map((x) => (x.t === "bulk" ? x.v : "")) : [];
  const rows = players.slice().sort((a, b) => (ask.rev === "yes" ? b[0] - a[0] : a[0] - b[0]));
  return (
    <LabFrame id="read-range" onReset={() => (setAsk(TOP), setZed(false))}>
      <div className="presets" role="group" aria-label="Example questions">
        {PRESETS.map(([name, p]) => (
          <button key={name} type="button" aria-pressed={same(ask, p)} onClick={() => setAsk(p)}>
            {name}
          </button>
        ))}
      </div>
      <Seg label="What the two numbers mean" value={ask.by} onChange={(by) => set({ by, most: "" })} options={[["place", "Places"], ["score", "Scores (BYSCORE)"]]} />
      <Seg label="Order" value={ask.rev} onChange={(rev) => set({ rev })} options={[["no", "Lowest score first"], ["yes", "Highest score first (REV)"]]} />
      <div className="row end">
        <Field label="First number" size="w-s" value={ask.from} maxLength={20} onChange={(e) => set({ from: e.target.value })} />
        <Field label="Second number" size="w-s" value={ask.to} maxLength={20} onChange={(e) => set({ to: e.target.value })} />
        {ask.by === "score" && <Field label="At most (LIMIT)" size="w-s" value={ask.most} maxLength={6} onChange={(e) => set({ most: e.target.value })} />}
        <Btn onClick={() => setZed(!zed)}>{zed ? "Remove zed again" : "zed arrives with 5000 points"}</Btn>
      </div>
      <div className="wire" aria-live="polite">
        <div>
          <span className="muted">&gt; </span>
          {line}
        </div>
        <div style={{ whiteSpace: "pre-wrap", color: reply.t === "error" ? "var(--fail)" : undefined }}>{formatReply(reply)}</div>
      </div>
      <div className="scroll">
        <table className="mix">
          <thead>
            <tr>
              <th>Place</th>
              <th>Player</th>
              <th>Score</th>
              <th>Answer</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([s, e], i) => (
              <tr key={e} className={got.includes(e) ? "on" : ""}>
                <td>{i}</td>
                <td className="mono">{e}</td>
                <td>{s}</td>
                <td>{got.includes(e) ? <strong>yes</strong> : <span className="muted">no</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Stats items={[["Players in the list", players.length], ["Players in the answer", got.length]]} />
    </LabFrame>
  );
}
