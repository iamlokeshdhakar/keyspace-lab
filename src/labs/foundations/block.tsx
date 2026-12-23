"use client";
import { useState } from "react";
import { Btn, Field, LabFrame, Seg, Stats } from "@/components/ui";
import { MIN, MAX, plan, type How } from "@/sims/block";

const f = (n: number) => n.toLocaleString("en");
const TRY = [60, 61, 100, 252, 253, 5000, 600_000, 1_000_000, 2_000_000];

export function BlockLab() {
  const [raw, setRaw] = useState("60");
  const [how, setHow] = useState<How>("set");
  const typed = Number(raw.replace(/[,\s]/g, ""));
  const good = Number.isInteger(typed) && typed >= MIN && typed <= MAX;
  const len = good ? typed : 60;
  const p = plan(len, how);
  return (
    <LabFrame id="block" onReset={() => (setRaw("60"), setHow("set"))}>
      <div className="row end">
        <Field label="Length of the text, in bytes" size="w-m" inputMode="numeric" value={raw} onChange={(e) => setRaw(e.target.value)} />
        <Btn onClick={() => setRaw(String(Math.max(MIN, len - 1)))}>1 byte less</Btn>
        <Btn kind="primary" onClick={() => setRaw(String(Math.min(MAX, len + 1)))}>
          1 byte more
        </Btn>
      </div>
      {!good && (
        <p className="verdict no" style={{ margin: 0 }} role="status">
          Type a whole number from {f(MIN)} to {f(MAX)}. The numbers here are for 60 bytes.
        </p>
      )}
      <div className="presets" role="group" aria-label="Example lengths">
        {TRY.map((n) => (
          <button key={n} type="button" aria-pressed={n === len} onClick={() => setRaw(String(n))}>
            {f(n)}
          </button>
        ))}
      </div>
      <Seg
        label="How the text was saved"
        value={how}
        onChange={setHow}
        options={[
          ["set", "Saved at once (SET)"],
          ["append", "Grown by one byte (APPEND)"],
        ]}
      />
      <div className="wire" aria-live="polite">
        {how === "append" && (
          <div>
            The old block was full, so the last byte didn&apos;t fit. Room to ask for: {len < 1024 * 1024 ? `2 × ${f(len)}` : `${f(len)} + ${f(1024 * 1024)}`} = {f(p.want)} bytes of text
          </div>
        )}
        <div>
          Header {p.header} + {how === "set" ? "text" : "room"} {f(p.want)} + end 1 = {f(p.asked)} bytes
        </div>
        <div>
          The next block that exists: <strong>{f(p.block)} bytes</strong>
        </div>
      </div>
      <div className="bars">
        <div className="bar">
          <span>The block</span>
          <span className="t">
            <i style={{ width: `${(p.header / p.block) * 100}%`, background: "var(--network)" }} />
            <i style={{ width: `${(len / p.block) * 100}%`, background: "var(--memory)" }} />
          </span>
          <span className="v">{Math.round((len / p.block) * 100)}% text</span>
        </div>
      </div>
      <Stats
        items={[
          ["Bytes in the block", f(p.block)],
          ["Length of the text", f(len)],
          ["Room in the block (capacity)", f(p.room)],
          ["Free room", f(p.room - len), p.room - len > len / 2 ? "bad" : undefined],
        ]}
      />
      <p className="small muted" style={{ margin: 0 }}>
        Blocks of these sizes exist near this one: {p.near.map((n, i) => (
          <span key={n}>
            {i > 0 && ", "}
            {n === p.block ? <strong>{f(n)}</strong> : f(n)}
          </span>
        ))}
        .
      </p>
    </LabFrame>
  );
}
