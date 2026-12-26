"use client";
import { useState } from "react";
import { Btn, Field, LabFrame, Notes, Pick, Seg, Stats } from "@/components/ui";
import { entryBytes, idText, nodeBytes, type StreamVal } from "@/engine/ext/stream-model";
import { fmtBytes } from "@/engine/sizes";
import { useRedis } from "@/lib/useRedis";
import { Ran } from "../shared";
import { StreamNodes } from "@/components/StreamNodes";

const T0 = 1_760_000_000_000;
const reading = (i: number) => `temp ${18 + (i % 7)} hum ${40 + ((i * 3) % 11)}`;
const SETUP = [0, 1, 2].map((i) => `XADD temps ${T0 + i * 1000}-0 ${reading(i)}`);

function figures(s: StreamVal | null) {
  if (!s) return { nodes: 0, bytes: 0, dead: 0, wasted: 0 };
  const gone = s.nodes.flatMap((n) => n.entries.filter((e) => e.deleted).map((e) => entryBytes(n, e)));
  return { nodes: s.nodes.length, bytes: s.nodes.reduce((k, n) => k + nodeBytes(n), 0), dead: gone.length, wasted: gone.reduce((a, b) => a + b, 0) };
}

export function StreamLab({ variant = "nodes" }: { variant?: string }) {
  const start = variant === "trim" ? "4" : "6";
  const h = useRedis(SETUP, { "stream-node-max-entries": start });
  const [limit, setLimit] = useState(start);
  const [next, setNext] = useState(3);
  const [pick, setPick] = useState("");
  const [max, setMax] = useState("6");
  const [how, setHow] = useState<"~" | "=">("~");
  const kv = h.redis.lookup("temps", "peek");
  const s = kv?.value.type === "stream" ? kv.value : null;
  const f = figures(s);
  const alive = s ? s.nodes.flatMap((n) => n.entries.filter((e) => !e.deleted).map((e) => idText(e.id))) : [];
  const target = alive.includes(pick) ? pick : (alive[Math.floor(alive.length / 2)] ?? "");
  const add = (k: number, fields: (i: number) => string) => {
    for (let i = next; i < next + k; i++) h.run(`XADD temps ${T0 + i * 1000}-0 ${fields(i)}`);
    setNext(next + k);
  };
  const full = (s?.nodes.reduce((k, n) => k + n.entries.length, 0) ?? 0) > 60;
  return (
    <LabFrame id="stream" onReset={() => (h.reset(), setLimit(start), setNext(3), setPick(""), setMax("6"), setHow("~"))}>
      <div className="row">
        <Btn kind="primary" disabled={full} onClick={() => add(1, reading)}>Add one (XADD)</Btn>
        <Btn disabled={full} onClick={() => add(1, (i) => `error overheated code ${500 + (i % 9)}`)}>Add one with other fields</Btn>
        <Btn disabled={full} onClick={() => add(5, reading)}>Add five</Btn>
      </div>
      <div className="row end">
        <Pick label="Entry" size="grow" value={target} options={alive} onChange={setPick} />
        <Btn disabled={!target} onClick={() => h.run(`XDEL temps ${target}`)}>Delete it (XDEL)</Btn>
        <Pick label="Entries in one block, at most" size="w-s" value={limit} options={["3", "4", "6", "100"]} onChange={(v) => (setLimit(v), h.run(`CONFIG SET stream-node-max-entries ${v}`))} />
      </div>
      <div className="row end">
        <Seg named label="How to shorten" value={how} options={[["~", "About (~)"], ["=", "Exactly (=)"]]} onChange={setHow} />
        <Field label="Entries to keep" size="w-s" inputMode="numeric" value={max} maxLength={4} onChange={(e) => setMax(e.target.value)} />
        <Btn onClick={() => h.run(`XTRIM temps MAXLEN ${how} ${max.trim() || "x"}`)}>Shorten the stream (XTRIM)</Btn>
      </div>
      <Ran last={h.last} />
      <Stats
        items={[
          ["Entries (XLEN)", s?.length ?? 0],
          ["Blocks of memory", f.nodes],
          ["Bytes in the blocks", fmtBytes(f.bytes)],
          ["Deleted, but still in memory", f.dead],
          ["Bytes of the deleted entries", `${f.wasted} B`],
          ["Memory for the whole key, about", kv ? fmtBytes(h.redis.keyMemory(kv)) : "0 B"],
        ]}
      />
      {s && <p className="small muted" style={{ margin: 0 }}>In the lab, a block is full after {limit} entries. In Redis the normal limit is 100 entries or 4,096 bytes.</p>}
      {s ? <StreamNodes s={s} /> : <p className="muted">The key is gone.</p>}
      <Notes items={h.last?.notes ?? []} empty={h.last ? "The last command only changed a setting." : "Press a button. Then you read here what Redis does."} />
    </LabFrame>
  );
}
