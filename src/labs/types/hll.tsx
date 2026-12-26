"use client";
import { useMemo, useReducer, useState } from "react";
import { Btn, Field, LabFrame, Notes, Seg, Stats } from "@/components/ui";
import { MiniRedis } from "@/engine/redis";
import { fmtBytes } from "@/engine/sizes";
import { toBytes } from "@/engine/util";
import { q, useRedis } from "@/lib/useRedis";
import { estimateOf, hashBits, hllReducer, initHll, inspect, trueCount, type HllState } from "@/sims/hlllab";
import { Ran } from "../shared";
import { plural } from "@/lib/words";

const n = (x: number) => x.toLocaleString("en-US");
const off = (est: number, real: number) => (real ? ((est - real) / real) * 100 : 0);
const pct = (x: number) => `${x > 0 ? "+" : ""}${x.toFixed(2)}%`;

/** Error of each measurement so far, with the band of one standard error. */
function ErrorPlot({ points }: { points: HllState["points"] }) {
  const W = 600;
  const H = 190;
  const y = (e: number) => H / 2 - (Math.max(-3, Math.min(3, e)) / 3) * (H / 2 - 14);
  const x = (v: number) => 44 + ((Math.log10(Math.max(1, v)) - 0) / 6) * (W - 56);
  return (
    <svg className="plot" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Difference after each step: ${points.map((p) => `${plural(p.n, "user")} ${pct(off(p.estimate, p.n))}`).join(", ") || "nothing added yet"}`}>
      <rect x={44} width={W - 56} y={y(0.81)} height={y(-0.81) - y(0.81)} fill="var(--persist-soft)" opacity={0.5} />
      <line x1={44} x2={W - 12} y1={y(0)} y2={y(0)} stroke="var(--line-strong)" />
      {[2, 0, -2].map((e) => <text key={e} x={4} y={y(e) + 4}>{pct(e)}</text>)}
      {[1, 2, 3, 4, 5].map((e) => <text key={e} x={x(10 ** e)} y={H - 2} textAnchor="middle">{n(10 ** e)}</text>)}
      {points.map((p, i) => <circle key={i} cx={x(p.n)} cy={y(off(p.estimate, p.n))} r={i === points.length - 1 ? 7 : 4} fill="var(--accent)" />)}
    </svg>
  );
}

function Count() {
  const [s, go] = useReducer(hllReducer, undefined, initHll);
  const [key, setKey] = useState<"mon" | "tue">("mon");
  const seen = s.seen[key];
  const next = seen.reduce((m, [, b]) => Math.max(m, b), key === "tue" ? 5000 : 0);
  const real = trueCount(s, [key]);
  const est = estimateOf(s, [key]);
  const info = inspect(s.redis, key);
  const add = (k: number) => go({ type: "visit", key, from: next, n: k });
  const both = trueCount(s, ["mon", "tue"]);
  const bothEst = estimateOf(s, ["mon", "tue"]);
  const last = seen[seen.length - 1];
  const setSize = useMemo(() => {
    // A set of this many short strings, extrapolated from a sample that really was built.
    const m = Math.min(real, 2000);
    if (!m) return 0;
    const r = new MiniRedis({ now: () => 0 });
    r.call(["SADD", "s", ...Array.from({ length: m }, (_, i) => `user:${i}`)]);
    return (r.usedMemory() / m) * real;
  }, [real]);
  return (
    <LabFrame id="hll" onReset={() => (go({ type: "reset" }), setKey("mon"))}>
      <Seg named label="Day" value={key} options={[["mon", "Monday (mon)"], ["tue", "Tuesday (tue): starts with user 5,000"]]} onChange={setKey} />
      <div className="row">
        {[1, 100, 1000, 10000].map((k) => <Btn key={k} kind={k === 1000 ? "primary" : ""} disabled={next + k > 200000} onClick={() => add(k)}>Add {n(k)} new {k === 1 ? "user" : "users"}</Btn>)}
        <Btn disabled={!last} onClick={() => last && go({ type: "visit", key, from: last[0], n: last[1] - last[0] })}>Add the last users again</Btn>
      </div>
      <Stats
        items={[
          ["Real number of users", n(real)],
          ["What Redis says (PFCOUNT)", n(est)],
          ["Difference", real ? pct(off(est, real)) : "none"],
          ["Form", info ? (info.dense ? "full (dense)" : "small (sparse)") : "none"],
          ["Size of the value", info ? fmtBytes(info.bytes) : "0 B"],
          ["Memory for a set, about", fmtBytes(Math.round(setSize))],
        ]}
      />
      <p style={{ margin: 0 }} aria-live="polite">{s.last || "Add some users. Watch the difference and the size."}</p>
      <div className="panel">
        <h4>Monday: how far the number is off after each step</h4>
        <ErrorPlot points={s.points} />
        <p className="small muted" style={{ margin: "8px 0 0" }}>The coloured area is 0.81% up and down. With many counters, about two of three are inside it. The others are further off.</p>
      </div>
      <div className="row">
        <Btn disabled={!s.seen.mon.length || !s.seen.tue.length} onClick={() => go({ type: "merge" })}>Combine both days (PFMERGE)</Btn>
        <span aria-live="polite">{s.seen.mon.length && s.seen.tue.length ? `Both days together: Redis says ${n(bothEst)}. There were really ${n(both)} different users.` : "First add users to both days."}</span>
      </div>
      {s.seen.both && <p style={{ margin: 0 }}>The new key <span className="mono">both</span> says {n(estimateOf(s, ["both"]))}. For each register, Redis took the larger of the two numbers.</p>}
    </LabFrame>
  );
}

const WORDS = ["user:1", "user:2", "ana", "bo", "chen", "dev", "eli", "fay", "gus", "hana"];
function Registers() {
  const h = useRedis([]);
  const [ele, setEle] = useState("user:1");
  const [shown, setShown] = useState("user:1");
  const b = hashBits(toBytes(shown));
  const info = inspect(h.redis, "hll");
  const held = info?.registers[b.index] ?? 0;
  const add = (e: string) => {
    h.run(`PFADD hll ${q(e)}`);
    setShown(e);
    setEle(WORDS[(WORDS.indexOf(e) + 1) % WORDS.length]);
  };
  const filled = info ? Array.from(info.registers).filter(Boolean).length : 0;
  return (
    <LabFrame id="hll" onReset={() => (h.reset(), setEle("user:1"), setShown("user:1"))}>
      <form className="row end" onSubmit={(e) => (e.preventDefault(), add(ele))}>
        <Field label="Element" size="w-m" value={ele} maxLength={60} onChange={(e) => setEle(e.target.value)} />
        <Btn kind="primary" type="submit">Add (PFADD)</Btn>
        <Btn onClick={() => h.run(`PFADD hll ${Array.from({ length: 200 }, (_, i) => `x${h.version}-${i}`).join(" ")}`)}>Add 200 others</Btn>
        <Btn onClick={() => h.run("PFCOUNT hll")}>Count (PFCOUNT)</Btn>
      </form>
      <Ran last={h.last && h.last.argv.length < 20 ? h.last : null} />
      <div>
        <span className="cap">The 64-bit hash of {shown || '""'}, lowest bit first. Fourteen bits choose the register. After them, count until the first 1.</span>
        <div className="bits" role="img" aria-label={`Register ${b.index}, run of ${b.count}`}>
          {b.bits.map((x, i) => <i key={i} className={i < 14 ? "on" : i < 14 + b.count ? "hit" : ""}>{x}</i>)}
        </div>
      </div>
      <Stats
        items={[
          ["Number of the register", n(b.index)],
          ["Zeros and the first 1", b.count],
          ["So many or more happen in", `1 of ${n(2 ** (b.count - 1))}`],
          ["Number in this register now", held],
          ["Registers in use", `${n(filled)} of 16,384`],
        ]}
      />
      <div className="panel">
        <h4>{info ? (info.dense ? `Full form (dense): 16,384 registers of 6 bits, ${n(info.bytes)} bytes in all` : `Small form (sparse): ${n(info.bytes)} bytes in all`) : "The key doesn't exist yet"}</h4>
        <div className="chips">
          {info?.ops.slice(0, 60).map((o, i) => <span key={i} className={`chip ${o.op === "VAL" ? "mem" : ""}`}>{o.op === "VAL" ? (o.run === 1 ? `one register holds ${o.value}` : `${o.run} registers hold ${o.value}`) : `${n(o.run)} empty`}</span>)}
          {info && info.ops.length > 60 && <span className="muted small">{n(info.ops.length - 60)} more</span>}
          {info?.dense && Array.from(info.registers.slice(0, 64)).map((v, i) => <span key={i} className={`chip ${v ? "mem" : ""}`}>{v}</span>)}
          {info?.dense && <span className="muted small">the first 64 registers</span>}
        </div>
      </div>
      <Notes items={h.last?.notes ?? []} empty="Add an element to see what it changes." />
    </LabFrame>
  );
}

export function HllLab({ variant = "count" }: { variant?: string }) {
  return variant === "registers" ? <Registers /> : <Count />;
}
