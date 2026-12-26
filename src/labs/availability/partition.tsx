"use client";
import { useReducer } from "react";
import { Btn, LabFrame, Log, Range, Seg, Stats } from "@/components/ui";
import { usePlay } from "@/lib/usePlay";
import { initPartition, letter, missingWrites, partitionReducer, PDEFAULTS, quorum, voters, type PartitionAction, type PartitionState, type PNode } from "@/sims/partition";
import { plural } from "@/lib/words";

const START: Record<string, PartitionState["p"]> = {
  partition: PDEFAULTS,
  election: { ...PDEFAULTS, replicas: 2 },
  coverage: { ...PDEFAULTS, spread: false },
};
const TITLES: Record<string, string> = { partition: "Cut the network", election: "Choose a replica", coverage: "Three rooms" };
const sec = (t: number) => `${(t / 1000).toFixed(1)}s`;

function NodeCard({ n, s, go }: { n: PNode; s: PartitionState; go: (a: PartitionAction) => void }) {
  const view = s.views[n.cut ? 1 : 0];
  const other = s.views[n.cut ? 0 : 1];
  // What the nodes that can't reach this one say about it.
  const mark = (n.up ? other : view)?.flags[n.id]?.mark;
  const state = !n.up ? "stopped" : n.cut ? "cut off" : "running";
  const plan = view?.plans[n.id];
  return (
    <div className={`node ${n.up ? (n.role === "replica" ? "rep" : "") : "down"}`}>
      <header>
        <b>
          <span className={`swatch own-${n.shard}`} />
          {n.id}
        </b>
        <span className="tag">{n.role}</span>
      </header>
      <dl>
        <dt>state</dt>
        <dd>
          {state}
          {mark && mark !== "quiet" ? `, the others say: ${mark === "fail" ? "down" : "maybe down"}` : ""}
        </dd>
        <dt>has</dt>
        <dd>{plural(n.data.length, "change")}</dd>
        {plan && n.up && (
          <>
            <dt>vote</dt>
            <dd>{plan.tooOld ? "its data is too old" : `will ask at ${sec(plan.at)}`}</dd>
          </>
        )}
      </dl>
      <div className="row">
        <Btn onClick={() => go({ type: "stop", id: n.id })}>
          {n.up ? "Stop" : "Start"} {n.id}
        </Btn>
        <Btn kind="quiet" onClick={() => go({ type: "cut", id: n.id })}>
          {n.cut ? "Reconnect" : "Cut off"} {n.id}
        </Btn>
      </div>
    </div>
  );
}

export function PartitionLab({ variant = "partition" }: { variant?: string }) {
  const [s, go] = useReducer(partitionReducer, START[variant] ?? PDEFAULTS, initPartition);
  const [play, setPlay] = usePlay(() => go({ type: "run", ms: 500 }), 500);
  const set = (p: Partial<PartitionState["p"]>) => go({ type: "params", p });
  const lost = missingWrites(s);
  const sides = s.views.flatMap((v, i) => (v ? [{ v, i, name: s.views[1] ? (i ? "Cut-off side" : "Connected side") : "Cluster" }] : []));
  return (
    <LabFrame id="partition" title={TITLES[variant] ?? TITLES.partition} onReset={() => (setPlay(false), go({ type: "reset" }))}>
      <div className="row">
        <Range label="Number of primaries" value={s.p.primaries} min={3} max={6} onChange={(primaries) => set({ primaries })} />
        <Range label="Silence until “down” (cluster-node-timeout)" value={s.p.timeout} min={2} max={15} unit=" s" onChange={(timeout) => set({ timeout })} />
      </div>
      <div className="row">
        <Seg named label="Replicas for each primary" value={String(s.p.replicas)} options={[["1", "1"], ["2", "2"]]} onChange={(r) => set({ replicas: Number(r) })} />
        <Seg named label="Where is the replica?" value={s.p.spread ? "spread" : "same"} options={[["spread", "In another room"], ["same", "In the same room"]]} onChange={(p) => set({ spread: p === "spread" })} />
        <label className="check">
          <input type="checkbox" checked={s.p.coverage} onChange={(e) => set({ coverage: e.target.checked })} /> Stop everything if a slot has no server
        </label>
      </div>
      <div className="row">
        <Btn kind="primary" onClick={() => go({ type: "run", ms: 1000 })}>
          1 second later
        </Btn>
        <Btn onClick={() => go({ type: "run", ms: 10000 })}>10 seconds later</Btn>
        <Btn onClick={() => setPlay(!play)}>{play ? "Pause" : "Play"}</Btn>
        {s.views[1] && <Btn onClick={() => go({ type: "heal" })}>Repair the network</Btn>}
      </div>
      <Stats
        items={[
          ["Clock", sec(s.time)],
          ...sides.map(({ v, i, name }): [string, string, "good" | "bad"] => [name, `${v.ok ? "ok" : "fail"}, ${voters(s, i).length} of ${s.p.primaries} primaries`, v.ok ? "good" : "bad"]),
          ["A majority is", quorum(s.p.primaries)],
          ["Changes refused", s.views.reduce((n, v) => n + (v?.refused ?? 0), 0)],
          ["OK, but lost", lost, lost ? "bad" : undefined],
        ]}
      />
      {sides.map(({ v, i, name }) => (
        <div key={i}>
          <p className="small" style={{ margin: "0 0 6px" }}>
            {name}: {v.why}
          </p>
          <div className="slots" role="img" aria-label={`${name}, owners of the slots: ${v.owner.map((o) => `${o.id}${v.flags[o.id]?.mark === "fail" ? " failed" : ""}`).join(", ")}`}>
            {v.owner.map((o, shard) => (
              <div key={shard} className={v.flags[o.id]?.mark === "fail" ? "own-x" : `own-${shard}`} style={{ flex: 1 }}>
                {o.id}
              </div>
            ))}
          </div>
        </div>
      ))}
      <div className="av-boxes">
        {[0, 1, 2].map((z) => {
          const list = s.nodes.filter((n) => n.zone === z);
          return (
            <div key={z} className={`av-box ${list.every((n) => n.cut) ? "cut" : ""}`} role="group" aria-label={`Room ${z + 1}`}>
              <h4>Room {z + 1}</h4>
              <div className="row">
                <Btn kind="danger" onClick={() => go({ type: "stopZone", zone: z })}>
                  {list.some((n) => n.up) ? "Stop" : "Start"} room {z + 1}
                </Btn>
                <Btn onClick={() => go({ type: "cutZone", zone: z })}>
                  {list.some((n) => !n.cut) ? "Cut off" : "Reconnect"} room {z + 1}
                </Btn>
              </div>
              {list.map((n) => (
                <NodeCard key={n.id} n={n} s={s} go={go} />
              ))}
            </div>
          );
        })}
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {letter(0)} is a primary at the start, and {letter(0)}1 is its replica. On each side, a program makes one change in a second for each primary.
      </p>
      <Log entries={s.log} unit={sec} />
    </LabFrame>
  );
}
