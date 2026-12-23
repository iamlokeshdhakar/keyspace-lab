"use client";
import { useState } from "react";
import { Btn, Field, LabFrame, Notes, Pick, Range, Seg, Stats } from "@/components/ui";
import { bitAt, readField, type BitOp } from "@/engine/ext/bits";
import { MiniRedis } from "@/engine/redis";
import { fmtBytes } from "@/engine/sizes";
import { useRedis, type RedisHandle } from "@/lib/useRedis";
import { Ran } from "../shared";

const strAt = (h: RedisHandle, k: string) => {
  const v = h.redis.lookup(k, "peek")?.value;
  return v?.type === "string" ? v.s : "";
};
const DAYS = ["mon", "tue", "wed"] as const;
const USERS = 24;
const OPS: [BitOp, string, string][] = [
  ["AND", "AND", "Users who came on all three days."],
  ["OR", "OR", "Users who came on at least one day."],
  ["XOR", "XOR", "Users who came on one day or on all three."],
  ["NOT", "NOT", "Users who did not come on Monday. NOT works with only one key."],
  ["DIFF", "DIFF", "Users who came on Monday and on no other day."],
  ["DIFF1", "DIFF1", "Users who did not come on Monday, but on another day."],
  ["ANDOR", "ANDOR", "Users who came on Monday and on at least one other day."],
  ["ONE", "ONE", "Users who came on exactly one day."],
];
const on = (k: string, xs: number[]) => xs.map((x) => `SETBIT ${k} ${x} 1`);
const SETUP = [...on("mon", [1, 2, 5, 9, 14]), ...on("tue", [2, 5, 7, 14, 20]), ...on("wed", [5, 9, 11, 20])];

function BitRow({ name, s, onToggle }: { name: string; s: string; onToggle?: (i: number) => void }) {
  return (
    <div>
      <span className="cap mono">{name}</span>
      <div className="bits" role="group" aria-label={`Bits of ${name}`}>
        {Array.from({ length: USERS }, (_, i) => {
          const bit = bitAt(s, i);
          return onToggle ? (
            <button key={i} type="button" className={bit ? "on" : ""} aria-pressed={!!bit} aria-label={`${name}, user ${i}: ${bit}`} onClick={() => onToggle(i)}>
              {bit}
            </button>
          ) : (
            <i key={i} className={bit ? "hit" : ""} title={`user ${i}: ${bit}`}>
              {bit}
            </i>
          );
        })}
      </div>
    </div>
  );
}

/** What the same users would cost as a set. */
function setBytes(s: string): { members: number; bytes: number } {
  const ids: string[] = [];
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i)) for (let b = 0; b < 8; b++) if (bitAt(s, i * 8 + b)) ids.push(String(i * 8 + b));
  const r = new MiniRedis({ now: () => 0 });
  if (ids.length) r.call(["SADD", "mon", ...ids]);
  const kv = r.db.get("mon");
  return { members: ids.length, bytes: kv ? r.keyMemory(kv) : 0 };
}

function Bits() {
  const h = useRedis(SETUP);
  const [op, setOp] = useState<BitOp>("AND");
  const [far, setFar] = useState("1000");
  const line = (o: BitOp) => `BITOP ${o} result ${o === "NOT" ? "mon" : DAYS.join(" ")}`;
  const toggle = (k: string, i: number) => h.run(`SETBIT ${k} ${i} ${1 - bitAt(strAt(h, k), i)}`);
  const mon = strAt(h, "mon");
  const kv = h.redis.lookup("mon", "peek");
  const asSet = setBytes(mon);
  const setBit = (n: string) => (setFar(n), h.run(`SETBIT mon ${/^\d+$/.test(n.trim()) ? n.trim() : "-1"} 1`));
  return (
    <LabFrame id="bitmap" onReset={() => (h.reset(), setOp("AND"), setFar("1000"))}>
      <p className="small muted" style={{ margin: 0 }}>Each square is one user, from user 0 to user 23. 1 means: was here on this day. Press a square to change it.</p>
      {DAYS.map((d) => <BitRow key={d} name={d} s={strAt(h, d)} onToggle={(i) => toggle(d, i)} />)}
      <Seg named label="How to combine the days (BITOP)" value={op} options={OPS.map(([v, t]) => [v, t] as const)} onChange={setOp} />
      <div className="row">
        <Btn kind="primary" onClick={() => h.run(line(op))}>Combine the days</Btn>
        <span>{OPS.find((o) => o[0] === op)?.[2]}</span>
      </div>
      {strAt(h, "result") && <BitRow name="result" s={strAt(h, "result")} />}
      <div className="row end">
        <Field label="User number" size="w-m" inputMode="numeric" value={far} maxLength={12} onChange={(e) => setFar(e.target.value)} />
        <Btn onClick={() => setBit(far)}>Mark as here on Monday (SETBIT)</Btn>
        <Btn onClick={() => h.run("BITCOUNT mon")}>Count Monday (BITCOUNT)</Btn>
      </div>
      <div className="presets">
        {["1000", "1000000", "4294967295"].map((x) => (
          <button key={x} type="button" onClick={() => setBit(x)}>User {Number(x).toLocaleString("en-US")}</button>
        ))}
      </div>
      <Ran last={h.last} />
      <Stats
        items={[
          ["Length of the value mon", fmtBytes(mon.length)],
          ["Memory for the key mon", kv ? fmtBytes(h.redis.keyMemory(kv)) : "0 B"],
          ["Users on Monday", asSet.members],
          ["Memory for the same users in a set", fmtBytes(asSet.bytes)],
        ]}
      />
      <Notes items={h.last?.notes ?? []} empty="Nothing changed in the form of the value." />
    </LabFrame>
  );
}

type Op = "GET" | "SET" | "INCRBY";
const BYTES = 8;
function BitField() {
  const h = useRedis(["BITFIELD game:7 SET u8 #0 12 SET u8 #1 250 SET u8 #2 3 SET u8 #7 0"]);
  const [type, setType] = useState("u8");
  const [slot, setSlot] = useState(1);
  const [op, setOp] = useState<Op>("INCRBY");
  const [by, setBy] = useState("10");
  const [over, setOver] = useState<"WRAP" | "SAT" | "FAIL">("WRAP");
  const width = Number(type.slice(1));
  const signed = type[0] === "i";
  const count = Math.min(16, (BYTES * 8) / width);
  const at = Math.min(slot, count - 1);
  const s = strAt(h, "game:7");
  const cmd = `BITFIELD game:7 ${op === "GET" ? "" : `OVERFLOW ${over} `}${op} ${type} #${at}${op === "GET" ? "" : ` ${by.trim() || "x"}`}`;
  const [lo, hi] = signed ? [-(2 ** (width - 1)), 2 ** (width - 1) - 1] : [0, 2 ** width - 1];
  return (
    <LabFrame id="bitmap" onReset={() => (h.reset(), setType("u8"), setSlot(1), setOp("INCRBY"), setBy("10"), setOver("WRAP"))}>
      <div className="row end">
        <Pick label="Size (u8 = 8 bits, 0 to 255)" size="w-s" value={type} options={["u4", "i4", "u8", "i8", "u16", "i16"]} onChange={setType} />
        <Range label="Counter" value={at} min={0} max={count - 1} onChange={setSlot} />
        <Field label="Amount" size="w-s" value={by} maxLength={8} onChange={(e) => setBy(e.target.value)} />
      </div>
      <Seg named label="What to do" value={op} options={[["GET", "Read (GET)"], ["SET", "Store (SET)"], ["INCRBY", "Add (INCRBY)"]]} onChange={setOp} />
      <Seg named label="If the result is too big (OVERFLOW)" value={over} options={[["WRAP", "Start again (WRAP)"], ["SAT", "Stop at the limit (SAT)"], ["FAIL", "Change nothing (FAIL)"]]} onChange={setOver} />
      <div className="row">
        <Btn kind="primary" onClick={() => h.run(cmd)}>Run the command</Btn>
        <span className="mono">{cmd}</span>
      </div>
      <Ran last={h.last} />
      <div>
        <span className="cap">The first 8 bytes of game:7. The marked bits are counter {at}. It begins at bit {at * width}.</span>
        <div className="bits" role="img" aria-label={`Bits ${at * width} to ${at * width + width - 1} are counter ${at}`}>
          {Array.from({ length: BYTES * 8 }, (_, i) => <i key={i} className={i >= at * width && i < (at + 1) * width ? "hit" : bitAt(s, i) ? "on" : ""}>{bitAt(s, i)}</i>)}
        </div>
      </div>
      <Stats items={[["Number in this counter", String(readField(s, at * width, width, signed))], [`Numbers that fit into ${type}`, `${lo} to ${hi}`], ["Length of the value", `${s.length} B`]]} />
      <div>
        <span className="cap">All counters in these 8 bytes</span>
        <div className="chips">
          {Array.from({ length: count }, (_, i) => <span key={i} className={`chip ${i === at ? "server" : ""}`}>#{i} {String(readField(s, i * width, width, signed))}</span>)}
        </div>
      </div>
      <Notes items={h.last?.notes ?? []} empty="The result fits, so nothing special happened." />
    </LabFrame>
  );
}

export function BitmapLab({ variant = "bits" }: { variant?: string }) {
  return variant === "bitfield" ? <BitField /> : <Bits />;
}
