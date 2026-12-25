"use client";
import { useReducer } from "react";
import { Btn, LabFrame, Log, Stats } from "@/components/ui";
import { finished, initUpgrade, NODES, primaryOf, readable, upgradeReducer } from "@/sims/upgrade";

export function UpgradeLab() {
  const [s, go] = useReducer(upgradeReducer, undefined, initUpgrade);
  const p = primaryOf(s);
  return (
    <LabFrame id="operations" title="From 8.8 to 8.12" onReset={() => go({ type: "reset" })}>
      <div className="row">
        <Btn onClick={() => go({ type: "backup" })}>Make a backup</Btn>
        <Btn kind="danger" onClick={() => go({ type: "hiccup" })}>
          The network breaks for a long time
        </Btn>
      </div>
      <Stats
        items={[
          ["Orders", s.orders],
          ["Orders in the backup", s.backup ?? "no backup", s.backup === null ? "bad" : "good"],
          ["Orders lost", s.lost, s.lost ? "bad" : "good"],
          ["Seconds without writes", s.down, s.down ? "bad" : "good"],
        ]}
      />
      <div className="cols3">
        {NODES.map((id) => {
          const n = s.nodes[id];
          return (
            <div key={id} className={`node ${n.of ? "rep" : "caller"} ${n.ok ? "" : "down"}`}>
              <h4>{id}</h4>
              <p>
                <span className={`chip ${n.v === "8.12" ? "ok" : ""}`}>Redis {n.v}</span> {n.of ? `replica of ${n.of}` : "primary"}
              </p>
              <p className="small">{!n.of ? "Takes all writes." : !n.ok ? "Gets no new data." : readable(s, id) ? "Gets everything." : "Gets everything for now. A full copy would fail."}</p>
              <div className="stack">
                {n.v === "8.8" ? <Btn onClick={() => go({ type: "upgrade", id })}>Upgrade {id}</Btn> : <Btn onClick={() => go({ type: "back", id })}>Put 8.8 back on {id}</Btn>}
                {n.of === p && (
                  <Btn onClick={() => go({ type: "failover", id })} disabled={!n.ok}>
                    Failover to {id}
                  </Btn>
                )}
                {n.of && n.of !== p && <Btn onClick={() => go({ type: "attach", id })}>Let {id} follow the primary</Btn>}
              </div>
            </div>
          );
        })}
      </div>
      <p aria-live="polite" className={`verdict ${finished(s) ? "ok" : ""}`} style={{ margin: 0 }}>
        {finished(s) ? (s.down || s.lost ? "All three run 8.12. But your users noticed it." : "All three run 8.12, and your users noticed nothing.") : "Not finished yet. All three should run 8.12 and follow the primary directly."}
      </p>
      <Log entries={s.log} />
    </LabFrame>
  );
}
