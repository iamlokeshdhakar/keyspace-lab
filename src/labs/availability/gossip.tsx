"use client";
import { useReducer, useState } from "react";
import { Btn, LabFrame, Log, Pick, Range, Seg, Stats } from "@/components/ui";
import { usePlay } from "@/lib/usePlay";
import { countMark, gossipReducer, gossipWanted, initGossip, knownPairs, name, type Mark } from "@/sims/gossip";

const CELL: Record<Mark, [string, string, string]> = { unknown: ["", "·", "doesn't know"], ok: ["k", "ok", "knows"], pfail: ["p", "?", "suspects"], fail: ["f", "X", "is sure about the failure of"] };

export function GossipLab({ variant = "meet" }: { variant?: string }) {
  const joined = variant === "pfail";
  const [s, go] = useReducer(gossipReducer, { joined, n: 6 }, initGossip);
  const [a, setA] = useState("N1");
  const [b, setB] = useState("N2");
  const [victim, setVictim] = useState("N3");
  const [play, setPlay] = usePlay(() => go({ type: "round", times: 1 }), 700);
  const ids = Array.from({ length: s.n }, (_, i) => name(i));
  const at = (id: string) => Math.min(Number(id.slice(1)), s.n) - 1;
  const v = at(victim);
  const pairs = knownPairs(s);
  const all = s.n * (s.n - 1);
  return (
    <LabFrame id="gossip" title={joined ? "From a suspicion to a decision" : "Introduce a few, and wait"} onReset={() => (setPlay(false), go({ type: "reset", joined }))}>
      <div className="row end">
        <Seg named label="Number of servers" value={String(s.n)} options={[["6", "6"], ["9", "9"], ["12", "12"]]} onChange={(n) => (setPlay(false), go({ type: "reset", n: Number(n), joined }))} />
        <Btn kind="primary" onClick={() => go({ type: "round", times: 1 })}>
          1 second later
        </Btn>
        <Btn onClick={() => go({ type: "round", times: 5 })}>5 seconds later</Btn>
        <Btn onClick={() => setPlay(!play)}>{play ? "Pause" : "Play"}</Btn>
      </div>
      {!joined && (
        <div className="row end">
          <Pick label="Tell server" size="w-s" value={name(at(a))} options={ids} onChange={setA} />
          <Pick label="about server" size="w-s" value={name(at(b))} options={ids} onChange={setB} />
          <Btn onClick={() => go({ type: "meet", a: at(a), b: at(b) })}>CLUSTER MEET</Btn>
          <Btn onClick={() => go({ type: "chain" })}>Introduce all, in a chain</Btn>
        </div>
      )}
      <div className="row end">
        <Pick label="Server to stop" size="w-s" value={name(v)} options={ids} onChange={setVictim} />
        <Btn kind={s.up[v] ? "danger" : ""} onClick={() => go({ type: "toggle", id: v })}>
          {s.up[v] ? "Stop" : "Start"} {name(v)}
        </Btn>
        {joined && <Range label="cluster-node-timeout" value={s.timeout} min={4} max={15} unit=" s" onChange={(value) => go({ type: "timeout", value })} />}
        {!joined && <Range label="Others named in each message" value={s.entries ?? gossipWanted(s.n)} min={0} max={s.n - 2} onChange={(value) => go({ type: "entries", value })} />}
      </div>
      <Stats
        items={[
          ["Seconds", s.round],
          ...(joined ? [] : ([["Who knows whom", `${pairs} of ${all}`, pairs === all ? "good" : undefined]] as [string, string, "good" | undefined][])),
          ["Messages sent", s.packets.toLocaleString("en-US")],
          ["Sent in total", `${(s.bytes / 1024).toFixed(0)} KB`],
          ...(joined ? ([["Servers that suspect it", countMark(s, v, "pfail")], ["Servers that say it is down", countMark(s, v, "fail"), countMark(s, v, "fail") ? "bad" : undefined]] as [string, number, "bad" | undefined][]) : []),
        ]}
      />
      <div className="av-scroll" tabIndex={0} role="region" aria-label="What each server knows about the others">
        <table className="av-know">
          <thead>
            <tr>
              <th scope="col">server</th>
              {ids.map((x) => (
                <th key={x} scope="col">
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.view.map((row, i) => (
              <tr key={i}>
                <th scope="row">
                  {name(i)}
                  {s.up[i] ? "" : " (stopped)"}
                </th>
                {row.map((c, j) => (
                  <td key={j} className={i === j ? "" : `${CELL[c.mark][0]} ${c.fresh ? "n" : ""}`} aria-label={i === j ? "itself" : `${name(i)} ${CELL[c.mark][2]} ${name(j)}`}>
                    {i === j ? "me" : CELL[c.mark][1]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Each row is what one server knows. A dot means: never heard of it. {joined ? "A question mark is a suspicion (PFAIL). An X means: officially down (FAIL)." : "A frame around a field means that it's news from the last second."}
      </p>
      <Log entries={s.log} unit={(t) => `${t}s`} />
    </LabFrame>
  );
}
