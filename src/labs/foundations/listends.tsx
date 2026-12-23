"use client";
import { useState } from "react";
import { Btn, Field, LabFrame } from "@/components/ui";
import { ListRow } from "@/components/views";
import { q, useRedis } from "@/lib/useRedis";
import { Ran } from "../shared";

const FULL = 12;
/** A list seen from outside: values in a row, two ends, and a part that you read or keep. */
export function ListEnds() {
  const h = useRedis(["RPUSH queue ana ben"]);
  const [val, setVal] = useState("cem");
  const [from, setFrom] = useState("0");
  const [to, setTo] = useState("1");
  const kv = h.redis.lookup("queue", "peek");
  const items = kv?.value.type === "list" ? h.redis.listItems(kv.value) : [];
  const last = h.last?.argv[0]?.toUpperCase();
  const n = Number(from);
  const m = Number(to);
  const whole = /^-?\d+$/.test(from) && /^-?\d+$/.test(to);
  const at = (i: number) => (i < 0 ? items.length + i : i);
  const lit = last === "LRANGE" && whole ? ([Math.max(0, at(n)), at(m)] as const) : null;
  const add = (cmd: string) => {
    h.run(`${cmd} queue ${q(val)}`);
    const names = ["ana", "ben", "cem", "dia", "eli", "fay", "gus", "hal", "ida", "jon", "kim", "lea"];
    const i = names.indexOf(val);
    if (i >= 0) setVal(names[(i + 1) % names.length]!);
  };
  return (
    <LabFrame id="list" title="A list and its two ends" onReset={() => (h.reset(), setVal("cem"), setFrom("0"), setTo("1"))}>
      <div className="row end">
        <Field label="Value" size="w-m" value={val} maxLength={20} onChange={(e) => setVal(e.target.value)} />
        <Btn onClick={() => add("LPUSH")} disabled={items.length >= FULL}>
          Add at the front (LPUSH)
        </Btn>
        <Btn kind="primary" onClick={() => add("RPUSH")} disabled={items.length >= FULL}>
          Add at the back (RPUSH)
        </Btn>
      </div>
      <div className="row">
        <Btn onClick={() => h.run("LPOP queue")} disabled={!items.length}>
          Take from the front (LPOP)
        </Btn>
        <Btn onClick={() => h.run("RPOP queue")} disabled={!items.length}>
          Take from the back (RPOP)
        </Btn>
      </div>
      <div className="row end">
        <Field label="First position" size="w-s" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Field label="Last position" size="w-s" value={to} onChange={(e) => setTo(e.target.value)} />
        <Btn disabled={!whole} onClick={() => h.run(`LRANGE queue ${from} ${to}`)}>
          Read this part (LRANGE)
        </Btn>
        <Btn disabled={!whole || !items.length} onClick={() => h.run(`LTRIM queue ${from} ${to}`)}>
          Keep only this part (LTRIM)
        </Btn>
      </div>
      {!whole && <p className="small muted" style={{ margin: 0 }}>A position is a whole number, for example 0 or -1.</p>}
      {items.length >= FULL && <p className="small muted" style={{ margin: 0 }}>This lab stops at {FULL} values. Take one out before you add another.</p>}
      {items.length ? <ListRow items={items} lit={lit} /> : <p className="muted">The list is empty, so the key doesn&apos;t exist any more. Add a value, and Redis creates it again.</p>}
      <Ran last={h.last} />
    </LabFrame>
  );
}
