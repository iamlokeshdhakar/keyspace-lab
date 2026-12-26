"use client";
import { useReducer, useState } from "react";
import { Btn, LabFrame, Log, Range, Seg, Stats } from "@/components/ui";
import { usePlay } from "@/lib/usePlay";
import { blockReducer, initBlock, initTrack, race, staleKeys, TRACK_KEYS, trackReducer, type TrackAction, type TrackOpts, type TrackState } from "@/sims/netblock";
import { bufTick, effective, initBuf, OBUF_DEFAULTS, pipeline, poolModel, REPLY_BUF, transfer, type BufConfig, type BufState, type ClientClass } from "@/sims/network";

export function NetworkLab({ variant = "" }: { variant?: string }) {
  if (variant === "pool") return <PoolLab />;
  if (variant === "size") return <SizeLab />;
  if (variant === "buffers") return <BuffersLab />;
  if (variant === "blocking") return <BlockingLab />;
  if (variant === "tracking") return <TrackingLab />;
  return <PipelineLab />;
}

const n0 = (x: number) => Math.round(x).toLocaleString("en-US");
const time = (ms: number) => (ms === Infinity ? "no end" : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : ms >= 10 ? `${Math.round(ms)} ms` : ms >= 1 || ms === 0 ? `${ms.toFixed(1)} ms` : `${ms.toFixed(2)} ms`);

const DEPTHS = ["1", "10", "100", "1000"] as const;
const WHERE: [string, string, number][] = [["same", "Same computer", 0.03], ["room", "Same data centre", 0.5], ["far", "Another continent", 80]];

function PipelineLab() {
  const [depth, setDepth] = useState<(typeof DEPTHS)[number]>("1");
  const [where, setWhere] = useState("room");
  const [n, setN] = useState(1000);
  const rtt = WHERE.find(([k]) => k === where)![2];
  const d = Number(depth);
  const at = (x: number) => pipeline({ n, depth: x, rttMs: rtt, serverUs: 1, replyBytes: 40 });
  const r = at(d);
  const one = at(1);
  const shown = Math.min(r.batches, 5);
  const work = Math.min(d, n) / 1000;
  const trip = rtt + work;
  const pc = (ms: number) => `${(ms / (shown * trip)) * 100}%`;
  return (
    <LabFrame id="network" title="Many commands in one trip" onReset={() => (setDepth("1"), setWhere("room"), setN(1000))}>
      <Seg named label="Commands in one trip" value={depth} options={DEPTHS.map((x) => [x, Number(x).toLocaleString("en-US")] as const)} onChange={setDepth} />
      <Seg named label="Where is the server?" value={where} options={WHERE.map(([k, t]) => [k, t] as const)} onChange={setWhere} />
      <Range label="Commands in total" value={n} min={1000} max={100000} step={1000} onChange={setN} />
      <div className="rt" role="img" aria-label={`${shown === 1 ? "The only trip" : `The first ${shown} trips`}. ${Math.round(r.netShare * 100)}% of the time is waiting for the network.`}>
        {Array.from({ length: shown }, (_, i) => (
          <div key={i} className="rt-row">
            <span className="muted">trip {i + 1}</span>
            <div className="lane">
              <i className="net" style={{ left: pc(i * trip), width: pc(rtt / 2) }} />
              <i className="srv" style={{ left: pc(i * trip + rtt / 2), width: pc(work) }} />
              <i className="net" style={{ left: pc(i * trip + rtt / 2 + work), width: pc(rtt / 2) }} />
            </div>
          </div>
        ))}
      </div>
      <div className="legend">
        <span><i style={{ background: "var(--network)" }} />on the way</span>
        <span><i style={{ background: "var(--server)" }} />Redis works</span>
        {r.batches > shown && <span>{n0(r.batches - shown)} more trips follow</span>}
      </div>
      <Stats
        items={[
          ["Trips", n0(r.batches)],
          ["Time for all commands", time(r.totalMs), r.totalMs * 5 < one.totalMs ? "good" : undefined],
          ["Commands in a second", n0(r.perSec)],
          ["Time spent on the way", `${Math.round(r.netShare * 100)}%`],
        ]}
      />
      <p style={{ margin: 0 }} aria-live="polite">
        {d === 1 ? `The program sends one command and waits for the answer, ${n0(n)} times.` : `This is ${(one.totalMs / r.totalMs).toFixed(r.totalMs * 10 > one.totalMs ? 1 : 0)} times as fast as one command in each trip.`}
        {r.netShare < 0.5 ? " Now Redis itself needs most of the time. More commands in one trip hardly help any more." : ""}
        {r.spill ? ` The answers of one trip are bigger than ${REPLY_BUF / 1024} KB, so Redis needs extra memory for them.` : ""}
      </p>
    </LabFrame>
  );
}

type Way = "new" | "pool" | "shared";
function PoolLab() {
  const [way, setWay] = useState<Way>("pool");
  const [pool, setPool] = useState(50);
  const [apps, setApps] = useState(100);
  const [rps, setRps] = useState(2000);
  const base = { apps, rps, rttMs: 0.5, serverMs: 0.01, maxclients: 10000 };
  const r = poolModel({ ...base, pool: way === "shared" ? 1 : pool, perRequest: way === "new" });
  const held = way === "shared" ? apps : r.connections;
  const full = way === "pool" && r.utilisation >= 1;
  const text = {
    new: `Each command first opens a connection. That takes one more trip, and Redis has to greet ${n0(rps * apps)} new clients in a second.`,
    shared: "All commands of a program go over one connection, one behind the other, without waiting. But one very big answer, or a command that waits, stops all the others behind it.",
    pool: full
      ? "There are not enough connections. The commands wait inside the program, and the line gets longer and longer."
      : r.refused
        ? `Redis allows 10,000 connections. The others get the error "max number of clients reached". Most of the open ones do nothing.`
        : `On average, ${pool === 1 ? `the only connection of a program is busy ${Math.round(r.busy * 100)}% of the time.` : `${r.busy < 1 ? "less than one" : r.busy.toFixed(1)} of the ${pool} connections of a program ${r.busy < 1.05 ? "is" : "are"} busy.`}`,
  }[way];
  return (
    <LabFrame id="network" title="How many connections?" onReset={() => (setWay("pool"), setPool(50), setApps(100), setRps(2000))}>
      <Seg named label="How a program talks to Redis" value={way} options={[["new", "A new connection for each command"], ["pool", "A pool of connections"], ["shared", "One shared connection"]]} onChange={setWay} />
      <div className="row end">
        <Range label="Running copies of the program" value={apps} min={10} max={500} step={10} onChange={setApps} />
        <Range label="Commands in a second, each copy" value={rps} min={1000} max={20000} step={1000} onChange={setRps} />
        {way === "pool" && <Range label="Connections in each pool" value={pool} min={1} max={200} onChange={setPool} />}
      </div>
      <Stats
        items={[
          ["Connections that Redis has to hold", n0(held), held > 10000 ? "bad" : undefined],
          ["Refused, because the limit is 10,000", n0(Math.max(0, held - 10000)), held > 10000 ? "bad" : undefined],
          ["Time for one command", full ? "no end" : time(way === "new" ? r.latencyMs : way === "shared" ? 0.51 : r.latencyMs), full || way === "new" ? "bad" : "good"],
          ["Busy connections in each copy", way === "shared" ? "1" : r.busy.toFixed(1)],
        ]}
      />
      <p style={{ margin: 0 }} className={full || held > 10000 ? "verdict no" : ""} aria-live="polite">
        {text}
      </p>
      <p className="small muted" style={{ margin: 0 }}>A trip to the server and back takes 0.5 ms here, and a command 0.01 ms.</p>
    </LabFrame>
  );
}

const SIZES: [string, string, number][] = [["1", "1 KB", 1], ["10", "10 KB", 10], ["100", "100 KB", 100], ["1000", "1 MB", 1000], ["10000", "10 MB", 10000]];
const LINES: [string, string, number][] = [["1000", "1 Gbit/s", 1000], ["10000", "10 Gbit/s", 10000]];
function SizeLab() {
  const [size, setSize] = useState("1");
  const [line, setLine] = useState("1000");
  const [per, setPer] = useState(100);
  const kb = Number(size);
  const r = transfer({ kb, mbit: Number(line), rttMs: 0.5, perSec: per });
  const full = r.lineShare >= 1;
  return (
    <LabFrame id="network" title="Big answers" onReset={() => (setSize("1"), setLine("1000"), setPer(100))}>
      <Seg named label="Size of one answer" value={size} options={SIZES.map(([k, t]) => [k, t] as const)} onChange={setSize} />
      <div className="row end">
        <Seg named label="Network of the server" value={line} options={LINES.map(([k, t]) => [k, t] as const)} onChange={setLine} />
        <Range label="Answers in a second" value={per} min={100} max={5000} step={100} onChange={setPer} />
      </div>
      <div className="bars" role="img" aria-label={`Way there and back 0.5 ms, sending the bytes ${time(r.sendMs)}`}>
        {[["The way there and back", 0.5], ["Sending the bytes", r.sendMs]].map(([t, v]) => (
          <div key={t} className="bar">
            <span>{t}</span>
            <span className="t">
              <i style={{ width: `${(Number(v) / Math.max(0.5, r.sendMs)) * 100}%` }} />
            </span>
            <span className="v">{time(Number(v))}</span>
          </div>
        ))}
      </div>
      <Stats
        items={[
          ["Time until the answer is there", time(r.totalMs)],
          ["How full the network is", full ? "more than full" : `${r.lineShare < 0.01 ? "under 1" : Math.round(r.lineShare * 100)}%`, full ? "bad" : undefined],
          ["Most answers that fit in a second", n0(r.maxPerSec)],
        ]}
      />
      <p style={{ margin: 0 }} className={full ? "verdict no" : ""} aria-live="polite">
        {full ? `${n0(per)} answers of this size don't fit through the network. They wait in the memory of Redis, and the line gets longer.` : r.sendMs > 0.5 ? "The bytes themselves need more time than the way. A smaller answer helps more than a closer server." : "The answer is small, so nearly all the time is the way there and back."}
      </p>
    </LabFrame>
  );
}

const KINDS: [ClientClass, string][] = [["pubsub", "Listens to a channel"], ["normal", "A normal client"], ["replica", "A replica"]];
/** A client that reads slower than Redis writes to it, against the limits of the output buffer. */
function BuffersLab() {
  const [cls, setCls] = useState<ClientClass>("pubsub");
  const [inMb, setIn] = useState(3);
  const [outMb, setOut] = useState(2);
  const [cap, setCap] = useState("off");
  const [s, setS] = useState<BufState>(initBuf);
  const limit = OBUF_DEFAULTS[cls];
  const cfg: BufConfig = { cls, limit, inMbps: inMb, outMbps: outMb, backlogMb: 1, maxClientsMb: cap === "off" ? 0 : 100, othersMb: 40 };
  const tick = (k: number) => setS((x) => Array.from({ length: k }).reduce<BufState>((y) => bufTick(y, cfg), x));
  const [play, setPlay] = usePlay(() => tick(1), 300);
  const eff = effective(cfg);
  const again = () => (setPlay(false), setS(initBuf()));
  const top = Math.max(eff.hard, s.mb, 1);
  return (
    <LabFrame id="network" title="A client that reads too slowly" onReset={() => (again(), setCls("pubsub"), setIn(3), setOut(2), setCap("off"))}>
      <Seg named label="Kind of client" value={cls} options={KINDS} onChange={(c) => (setCls(c), again())} />
      <div className="row end">
        <Range label="Redis has to send" value={inMb} min={0} max={20} step={0.5} unit=" MB/s" onChange={setIn} />
        <Range label="The client reads" value={outMb} min={0} max={20} step={0.5} unit=" MB/s" onChange={setOut} />
        {cls !== "replica" && <Seg named label="maxmemory-clients" value={cap} options={[["off", "0 (off)"], ["on", "100 MB"]]} onChange={setCap} />}
      </div>
      <div className="row">
        <Btn kind="primary" onClick={() => tick(1)} disabled={!!s.closed}>
          1 second later
        </Btn>
        <Btn onClick={() => tick(10)} disabled={!!s.closed}>
          10 seconds later
        </Btn>
        <Btn onClick={() => setPlay(!play)} disabled={!!s.closed}>
          {play ? "Pause" : "Play"}
        </Btn>
        <Btn onClick={again}>Connect again</Btn>
      </div>
      <div className="mini-wave" role="img" aria-label={`Waiting answers in each second. Now ${s.mb} MB.`}>
        {s.history.map((v, i) => (
          <i key={i} className={eff.soft && v >= eff.soft ? "over" : ""} style={{ height: `${(v / top) * 100}%` }} />
        ))}
      </div>
      <Stats
        items={[
          ["Clock", `${s.t} s`],
          ["Waiting in the output buffer", `${s.mb} MB`, s.closed || (eff.soft && s.mb >= eff.soft) ? "bad" : undefined],
          ["Hard limit", eff.hard ? `${eff.hard} MB` : "none"],
          ["Soft limit", eff.soft ? `${eff.soft} MB for ${limit.softSec} s` : "none"],
          ["Connection", s.closed ? "closed by Redis" : "open", s.closed ? "bad" : "good"],
        ]}
      />
      {cls === "normal" && cap === "off" && <p style={{ margin: 0 }}>A normal client has no limit of its own. The buffer can grow until the memory is full.</p>}
      <Log entries={s.log} unit={(t) => `${t} s`} />
    </LabFrame>
  );
}

/** Three workers and one list: who waits, who is served first, whose time runs out. */
function BlockingLab() {
  const [s, go] = useReducer(blockReducer, undefined, initBlock);
  const [wait, setWait] = useState("0");
  return (
    <LabFrame id="network" title="Workers that wait for jobs" onReset={() => (go({ type: "reset" }), setWait("0"))}>
      <Seg named label="How long a worker waits" value={wait} options={[["0", "Without an end (0)"], ["5", "5 seconds"]]} onChange={setWait} />
      <div className="cols3">
        {s.clients.map((c) => (
          <div key={c.id} className="node caller">
            <header>
              <b>{c.id}</b>
              <span className={`tag ${c.state === "blocked" ? "hot" : ""}`}>{c.state === "blocked" ? `waits as number ${s.queue.indexOf(c.id) + 1}` : "free"}</span>
            </header>
            <p className="small" style={{ margin: "0 0 10px" }}>Last answer: {c.reply ?? "none yet"}</p>
            <Btn onClick={() => go({ type: "blpop", id: c.id, timeout: Number(wait) })} disabled={c.state === "blocked"}>
              BLPOP jobs {wait}
            </Btn>
          </div>
        ))}
      </div>
      <div className="row">
        <Btn kind="primary" onClick={() => go({ type: "rpush", n: 1 })}>
          Add one job
        </Btn>
        <Btn onClick={() => go({ type: "rpush", n: 3 })}>Add three jobs</Btn>
        <Btn onClick={() => go({ type: "multi" })}>Add and remove a job in a transaction</Btn>
        <Btn onClick={() => go({ type: "tick" })}>1 second later</Btn>
      </div>
      <Stats
        items={[
          ["Clock", `${s.t} s`],
          ["Jobs in the list", s.list.length ? s.list.join(" ") : "none"],
          ["Workers that wait", s.queue.length ? s.queue.join(", ") : "none"],
        ]}
      />
      <Log entries={s.log} unit={(t) => `${t} s`} />
    </LabFrame>
  );
}

type Mode = "default" | "noloop" | "optin" | "bcast";
/** CLIENT TRACKING from the side of app-1, with app-2 changing keys, and the race with two connections. */
function TrackingLab() {
  const [mode, setMode] = useState<Mode>("default");
  const [s, setS] = useState<TrackState>(initTrack);
  const [key, setKey] = useState(TRACK_KEYS[0]);
  const [conns, setConns] = useState<"1" | "2">("1");
  const [note, setNote] = useState("no");
  const o: TrackOpts = { bcast: mode === "bcast", noloop: mode === "noloop", optin: mode === "optin", maxKeys: 3 };
  const go = (a: TrackAction) => setS(trackReducer(s, a, o));
  const pick = (m: Mode) => (setMode(m), setS(initTrack()));
  const stale = staleKeys(s);
  const r = race(conns === "1" ? 1 : 2, note === "yes");
  const cmd = { default: "CLIENT TRACKING ON", noloop: "CLIENT TRACKING ON NOLOOP", optin: "CLIENT TRACKING ON OPTIN", bcast: "CLIENT TRACKING ON BCAST PREFIX user:" }[mode];
  return (
    <LabFrame id="network" title="A copy in the program itself" onReset={() => (pick("default"), setKey(TRACK_KEYS[0]), setConns("1"), setNote("no"))}>
      <Seg named label="What app-1 sent at the start" value={mode} options={[["default", "TRACKING ON"], ["noloop", "with NOLOOP"], ["optin", "with OPTIN"], ["bcast", "with BCAST"]]} onChange={pick} />
      <p className="mono small" style={{ margin: 0 }}>{cmd}</p>
      <Seg named label="Key" value={key} options={TRACK_KEYS.map((k) => [k, k] as const)} onChange={setKey} />
      <div className="row">
        <Btn kind="primary" onClick={() => go({ type: "read", key })}>
          app-1 reads {key}
        </Btn>
        <Btn onClick={() => go({ type: "write", key, by: "app-2" })}>app-2 changes {key}</Btn>
        <Btn onClick={() => go({ type: "write", key, by: "app-1" })}>app-1 changes {key}</Btn>
        {mode === "optin" && <Btn onClick={() => go({ type: "caching" })}>CLIENT CACHING YES</Btn>}
      </div>
      <div className="cols2">
        <div className="store cache">
          <h4>Copies in app-1</h4>
          <div className="chips">
            {Object.entries(s.cache).map(([k, v]) => (
              <span key={k} className={`chip ${stale.includes(k) ? "bad" : ""}`}>
                {k}, version {v}
                {stale.includes(k) ? ": out of date" : ""}
              </span>
            ))}
            {!Object.keys(s.cache).length && <span className="muted small">none</span>}
          </div>
        </div>
        <div className="store buf">
          <h4>What Redis has noted</h4>
          <div className="chips">
            {s.table.map(([k]) => (
              <span key={k} className="chip">
                app-1 has {k}
              </span>
            ))}
            {!s.table.length && <span className="muted small">{mode === "bcast" ? "only the beginning user:" : "nothing"}</span>}
          </div>
        </div>
      </div>
      <Stats
        items={[
          ["Reads from the own copy", s.localHits, s.localHits ? "good" : undefined],
          ["Reads that went to Redis", s.serverReads],
          ["Messages from Redis", s.invalidations],
          ["Copies that are out of date", stale.length, stale.length ? "bad" : "good"],
        ]}
      />
      <ul className="notes" aria-live="polite">
        {s.log.slice(-3).map((l, i) => (
          <li key={i}>{l.text}</li>
        ))}
      </ul>
      <h4 style={{ margin: 0 }}>What if the key changes while the answer is on its way?</h4>
      <div className="row">
        <Seg named label="Answers and messages" value={conns} options={[["1", "On one connection"], ["2", "On two connections"]]} onChange={setConns} />
        {conns === "2" && <Seg named label="app-1 writes a note first" value={note} options={[["no", "No"], ["yes", "Yes"]]} onChange={setNote} />}
      </div>
      <ol className="notes">
        {r.events.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ol>
      <p className={`verdict ${r.stale ? "no" : "ok"}`} style={{ margin: 0 }}>{r.stale ? "app-1 keeps the old value v1, and nobody will ever tell it." : "app-1 keeps no old value."}</p>
    </LabFrame>
  );
}
