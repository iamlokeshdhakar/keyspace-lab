"use client";
import { useReducer } from "react";
import { Btn, LabFrame, Log, Pick, Range, Seg, Stats } from "@/components/ui";
import { usePlay } from "@/lib/usePlay";
import { findReducer, initFind } from "@/sims/findprimary";
import { DEFAULTS, initSentinel, isCut, lostWrites, majority, sentinelReducer, votesFor, votesNeeded, type Redis, type Sentinel, type SentinelState } from "@/sims/sentinel";
import { plural } from "@/lib/words";

const sec = (t: number) => `${(t / 1000).toFixed(1)}s`;
const START: Record<string, SentinelState["p"]> = {
  failover: DEFAULTS,
  split: { ...DEFAULTS, sentinels: 5, quorum: 3 },
};

function Server({ r, go }: { r: Redis; go: (a: Parameters<typeof sentinelReducer>[1]) => void }) {
  return (
    <div className={`node ${r.up ? (r.role === "replica" ? "rep" : "") : "down"}`}>
      <header>
        <b>{r.id}</b>
        <span className={`tag ${r.up ? "" : "bad"}`}>{r.up ? r.role : "stopped"}</span>
      </header>
      <dl>
        <dt>has</dt>
        <dd>{plural(r.data.length, "change")}</dd>
        <dt>copies</dt>
        <dd>{r.of ?? "nobody"}</dd>
      </dl>
      <div className="row end">
        <Pick label={`Priority of ${r.id}`} size="w-s" value={String(r.priority)} options={["100", "10", "0"]} onChange={(v) => go({ type: "priority", id: r.id, value: Number(v) })} />
        <Btn onClick={() => go({ type: r.up ? "kill" : "start", id: r.id })}>
          {r.up ? "Stop" : "Start"} {r.id}
        </Btn>
      </div>
    </div>
  );
}

function Watcher({ x, need, go }: { x: Sentinel; need: number; go: (a: Parameters<typeof sentinelReducer>[1]) => void }) {
  const view = !x.up ? "stopped" : x.odown ? "we agree: down" : x.sdown ? "I think: down" : "all is well";
  return (
    <div className={`node caller ${x.up ? "" : "down"}`}>
      <header>
        <b>{x.id}</b>
        <span className={`tag ${view === "all is well" ? "ok" : "bad"}`}>{view}</span>
      </header>
      <dl>
        <dt>primary is</dt>
        <dd>
          {x.config.primary} (version {x.config.epoch})
        </dd>
        <dt>last vote</dt>
        <dd>{x.vote ? `${x.vote.to} in round ${x.vote.epoch}` : "none"}</dd>
        {x.run && (
          <>
            <dt>has</dt>
            <dd>
              {votesFor(x)} of {need} votes
            </dd>
          </>
        )}
      </dl>
      <Btn onClick={() => go({ type: x.up ? "kill" : "start", id: x.id })}>
        {x.up ? "Stop" : "Start"} {x.id}
      </Btn>
    </div>
  );
}

export function SentinelLab({ variant = "failover" }: { variant?: string }) {
  return variant === "client" ? <FindLab /> : <WatchLab variant={variant} />;
}

/** Step by step: how a program finds the primary, and what happens after a failover. */
function FindLab() {
  const [s, go] = useReducer(findReducer, undefined, () => initFind());
  const next = { ask: "Ask a Sentinel", connect: `Connect to server ${s.addr}`, check: "Check with ROLE", ready: "Connected" }[s.step];
  return (
    <LabFrame id="sentinel" title="Find the primary" onReset={() => go({ type: "mode", mode: "sentinel" })}>
      <Seg named label="What is in the settings of the program?" value={s.mode} options={[["sentinel", "Three Sentinels and a name"], ["fixed", "The address of server A"]]} onChange={(mode) => go({ type: "mode", mode })} />
      <div className="row">
        <Btn kind="primary" onClick={() => go({ type: "step" })} disabled={s.step === "ready"}>
          {next}
        </Btn>
        <Btn onClick={() => go({ type: "write" })} disabled={s.step !== "ready"}>
          Send a SET
        </Btn>
      </div>
      <div className="row">
        <Btn kind="danger" onClick={() => go({ type: "failover", late: false })} disabled={s.primary === "B"}>
          Failover to server B
        </Btn>
        <Btn kind="danger" onClick={() => go({ type: "failover", late: true })} disabled={s.primary === "B"}>
          Failover, and one Sentinel is late
        </Btn>
        <Btn onClick={() => go({ type: "news" })} disabled={s.belief === s.primary}>
          The late Sentinel hears the news
        </Btn>
        <Btn onClick={() => go({ type: "return" })} disabled={s.aUp}>
          Server A comes back
        </Btn>
      </div>
      <div className="cols3">
        <div className="node caller">
          <header>
            <b>Program</b>
            <span className={`tag ${s.step === "ready" ? "ok" : ""}`}>{s.step === "ready" ? `connected to ${s.addr}` : "not connected"}</span>
          </header>
        </div>
        {(["A", "B"] as const).map((id) => {
          const up = id === "B" || s.aUp;
          return (
            <div key={id} className={`node ${!up ? "down" : s.primary === id ? "" : "rep"}`}>
              <header>
                <b>Server {id}</b>
                <span className={`tag ${up ? "" : "bad"}`}>{!up ? "broken" : s.primary === id ? "primary" : "replica"}</span>
              </header>
            </div>
          );
        })}
      </div>
      <Stats items={[["The Sentinel that you ask believes", `server ${s.belief}`], ["Changes that worked", s.ok, s.ok ? "good" : undefined], ["Errors", s.failed, s.failed ? "bad" : undefined]]} />
      <Log entries={s.log} />
    </LabFrame>
  );
}

function WatchLab({ variant }: { variant: string }) {
  const [s, go] = useReducer(sentinelReducer, START[variant] ?? DEFAULTS, initSentinel);
  const [play, setPlay] = usePlay(() => go({ type: "run", ms: 500 }), 500);
  const lost = lostWrites(s).length;
  const refused = s.clients.reduce((n, c) => n + c.refused, 0);
  const leaders = s.redis.filter((r) => r.up && r.role === "primary").map((r) => r.id);
  return (
    <LabFrame id="sentinel" title={variant === "split" ? "Two primaries" : "Watch, agree, take over"} onReset={() => (setPlay(false), go({ type: "reset" }))}>
      <div className="row">
        <Seg named label="Number of Sentinels" value={String(s.p.sentinels)} options={[["3", "3"], ["5", "5"]]} onChange={(v) => go({ type: "params", p: { sentinels: v === "3" ? 3 : 5 } })} />
        <label className="check">
          <input type="checkbox" checked={s.p.minReplicas} onChange={(e) => go({ type: "params", p: { minReplicas: e.target.checked } })} /> min-replicas-to-write 1
        </label>
      </div>
      <div className="row">
        <Range label="Quorum" value={s.p.quorum} min={1} max={s.p.sentinels} onChange={(quorum) => go({ type: "params", p: { quorum } })} />
        <Range label="Silence until “down”" value={s.p.downAfter} min={2} max={30} unit=" s" onChange={(downAfter) => go({ type: "params", p: { downAfter } })} />
        <Range label="Longest silence of a replica" value={s.p.maxLag} min={1} max={20} unit=" s" onChange={(maxLag) => go({ type: "params", p: { maxLag } })} />
      </div>
      <div className="row">
        <Btn kind="primary" onClick={() => go({ type: "run", ms: 1000 })}>
          1 second later
        </Btn>
        <Btn onClick={() => go({ type: "run", ms: 10000 })}>10 seconds later</Btn>
        <Btn onClick={() => setPlay(!play)}>{play ? "Pause" : "Play"}</Btn>
        {isCut(s) && <Btn onClick={() => go({ type: "heal" })}>Repair the network</Btn>}
      </div>
      <Stats
        items={[
          ["Clock", sec(s.time)],
          ["Servers that act as primary", leaders.join(" and ") || "none", leaders.length === 1 ? undefined : "bad"],
          ["Votes that a leader needs", `${votesNeeded(s)} of ${s.p.sentinels}`],
          ["Changes with the answer OK", s.acked.length],
          ["Changes refused", refused],
          ["OK, but lost", lost, lost ? "bad" : undefined],
        ]}
      />
      <div className="av-boxes">
        {s.sentinels.map((x, i) => (
          <div key={x.id} className={`av-box ${s.cut[i] ? "cut" : ""}`} role="group" aria-label={`Computer ${i + 1}`}>
            <div className="spread">
              <h4>
                Computer {i + 1}
                {s.cut[i] ? ", cut off" : ""}
              </h4>
              <Btn kind="quiet" aria-label={`${s.cut[i] ? "Reconnect" : "Cut off"} computer ${i + 1}`} onClick={() => go({ type: "cut", box: i })}>
                {s.cut[i] ? "Reconnect" : "Cut off"}
              </Btn>
            </div>
            {s.redis[i] ? <Server r={s.redis[i]} go={go} /> : <p className="small muted">Here runs only a Sentinel.</p>}
            <Watcher x={x} need={votesNeeded(s)} go={go} />
          </div>
        ))}
      </div>
      <div className="panel">
        <h4>Two programs. Each makes one change in a second</h4>
        <ul className="notes">
          {s.clients.map((c) => (
            <li key={c.name}>
              {c.name} writes to {c.to}: {c.last || "nothing yet"}. Refused so far: {c.refused}.
            </li>
          ))}
        </ul>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        The quorum ({s.p.quorum}) decides when the primary counts as down. The majority ({majority(s)} of {s.p.sentinels}) decides who may act.
      </p>
      <Log entries={s.log} unit={sec} />
    </LabFrame>
  );
}
