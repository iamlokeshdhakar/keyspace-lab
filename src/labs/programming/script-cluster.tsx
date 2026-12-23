"use client";
import { useState } from "react";
import { Area, Btn, Field, LabFrame, Pick, Seg, Stats } from "@/components/ui";
import { slotOf, type ScriptResult } from "@/engine/lua/script";
import { evenRanges, ownerOf } from "@/sims/cluster";
import { Keys, Outcome, useBench, words } from "./script-parts";

const CASES: Record<string, { code: string; keys: string; args: string }> = {
  "Two keys with the same tag": { keys: "{u7}:cart {u7}:total", args: "5", code: `redis.call('INCRBY', KEYS[1], 1)\nreturn redis.call('INCRBY', KEYS[2], ARGV[1])` },
  "Two keys without a tag": { keys: "cart:7 total:7", args: "5", code: `redis.call('INCRBY', KEYS[1], 1)\nreturn redis.call('INCRBY', KEYS[2], ARGV[1])` },
  "A key that you didn't name": { keys: "{u7}:cart", args: "2", code: `redis.call('INCRBY', KEYS[1], 1)\nreturn redis.call('INCRBY', 'total:' .. ARGV[1], 5)` },
  "Never ends, only reads": { keys: "{u7}:cart", args: "", code: `local n = 0\nwhile true do\n  n = n + 1\nend` },
  "Writes, and then never ends": { keys: "{u7}:cart", args: "", code: `redis.call('SET', KEYS[1], 'half done')\nwhile true do end` },
};
const LOOPS = ["Never ends, only reads", "Writes, and then never ends"];
const HEADS = { none: "", plain: "#!lua\n", cross: "#!lua flags=allow-cross-slot-keys\n", ro: "#!lua flags=no-writes\n" };
type Head = keyof typeof HEADS;
const RANGES = evenRanges(["A", "B", "C"]);
const owner = (slot: number) => ownerOf(RANGES, slot) ?? "A";
const NODES = ["A", "B", "C"] as const;
type Node = (typeof NODES)[number];
const BUSY = "BUSY Redis is busy running a script. You can only call SCRIPT KILL or SHUTDOWN NOSAVE.";

export function ScriptCluster({ slow }: { slow: boolean }) {
  const names = Object.keys(CASES).filter((n) => LOOPS.includes(n) === slow);
  const FIRST = names[0];
  const b = useBench([], 60_000);
  const [preset, setPreset] = useState(FIRST);
  const [f, setF] = useState(CASES[FIRST]);
  const [head, setHead] = useState<Head>("none");
  const [node, setNode] = useState<Node>("A");
  const [replica, setReplica] = useState(false);
  const [out, setOut] = useState<ScriptResult | null>(null);
  const [other, setOther] = useState<string | null>(null);
  const keys = words(f.keys);
  const busy = out?.busy ?? null;
  const choose = (p: string) => (setPreset(p), setF(CASES[p]), setOut(null), setOther(null));
  const run = () => {
    b.configure({ cluster: slow ? null : { me: node, owner }, replica });
    setOther(null);
    setOut(b.call(["EVAL", HEADS[head] + f.code, String(keys.length), ...keys, ...words(f.args)]));
  };
  const kill = () => {
    if (!busy) return setOther("NOTBUSY No scripts in execution right now.");
    if (busy.wrote) return setOther("UNKILLABLE Sorry the script already executed write commands against the dataset. You can either wait the script termination or kill the server in a hard way using the SHUTDOWN NOSAVE command.");
    setOther("OK. The script has stopped, and its client gets an error.");
    setOut(null);
  };
  const shutdown = () => (b.reset(), setOut(null), setOther("The server has stopped without saving, and started again. Its last saved data was empty."));
  return (
    <LabFrame id="script" title={slow ? "A script that never ends" : "Three servers and one script"} onReset={() => (b.reset(), choose(FIRST), setHead("none"), setNode("A"), setReplica(false))}>
      <Pick label="Example" size="grow" value={preset} options={names} onChange={choose} />
      {!slow && <Seg named label="First line of the script" value={head} options={[["none", "None"], ["plain", "#!lua"], ["cross", "allow-cross-slot-keys"], ["ro", "no-writes"]]} onChange={setHead} />}
      <Area label="Script" value={f.code} rows={5} onChange={(e) => setF({ ...f, code: e.target.value })} />
      <div className="row end">
        <Field label="KEYS" value={f.keys} onChange={(e) => setF({ ...f, keys: e.target.value })} />
        <Field label="ARGV" size="w-s" value={f.args} onChange={(e) => setF({ ...f, args: e.target.value })} />
        {!slow && <Pick label="Send it to server" size="w-s" value={node} options={NODES} onChange={(v) => setNode(v as Node)} />}
        <Btn kind="primary" onClick={run} disabled={!!busy}>
          EVAL
        </Btn>
      </div>
      {!slow && (
        <label className="check">
          <input type="checkbox" checked={replica} onChange={(e) => setReplica(e.target.checked)} /> This server is a replica
        </label>
      )}
      <Stats
        items={[
          ...(slow ? [] : keys.slice(0, 3)).map((k): [string, string] => [`Slot of ${k}`, `${slotOf(k)}, server ${owner(slotOf(k))}`]),
          ["Main thread", busy ? "busy with the script" : "free", busy ? "bad" : "good"],
        ]}
      />
      {out && <Outcome r={out} />}
      {(slow || busy || other) && (
        <div className="panel">
          <h4>Another client asks at the same time</h4>
          <div className="row">
            <Btn onClick={() => setOther(busy ? BUSY : "PONG")}>PING</Btn>
            <Btn onClick={kill}>SCRIPT KILL</Btn>
            <Btn kind="danger" onClick={shutdown}>
              SHUTDOWN NOSAVE
            </Btn>
          </div>
          {other && (
            <p className="mono small" style={{ margin: "10px 0 0" }} aria-live="polite">
              {other}
            </p>
          )}
        </div>
      )}
      <Keys keys={b.keys} />
    </LabFrame>
  );
}
