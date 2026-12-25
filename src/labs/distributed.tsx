"use client";
import { WaitLineLab } from "./performance/waitline";
import { FullSyncLab, LagLab } from "./storage/repl-more";
import { ReplWaitLab } from "./storage/repl-wait";
import { Fragment, useReducer, useState, type ReactNode } from "react";
import { Btn, Field, LabFrame, Log, Pick, Range, Stats } from "@/components/ui";
import { usePlay } from "@/lib/usePlay";
import { clusterHealth, clusterReducer, crc16, hashedPart, initCluster, keySlot, ownerOf, primaries, route, SLOTS, slotsOf, type Hop } from "@/sims/cluster";
import { runLoop, type LoopParams } from "@/sims/eventloop";
import { CMD_BYTES, initRepl, replReducer } from "@/sims/replication";

/* ------------------------------------------------------------- event loop */

const LOOP: Record<string, LoopParams> = {
  simple: { clients: 4, thinkUs: 60, rttUs: 100, readUs: 5, execUs: 8, writeUs: 5, ioThreads: 1, slowAtUs: 300, slowUs: 0, durationUs: 1200 },
  slow: { clients: 10, thinkUs: 100, rttUs: 200, readUs: 4, execUs: 3, writeUs: 4, ioThreads: 1, slowAtUs: 4000, slowUs: 0, durationUs: 20000 },
  threads: { clients: 40, thinkUs: 0, rttUs: 100, readUs: 8, execUs: 2, writeUs: 8, ioThreads: 1, slowAtUs: 500, slowUs: 0, durationUs: 4000 },
};
const ms = (us: number) => (us >= 1000 ? `${(us / 1000).toFixed(2)} ms` : `${us.toFixed(0)} µs`);
/** The sliders each version is about. The others are under "More settings". */
const LOOP_MAIN: Record<string, string[]> = { simple: ["clients", "exec"], slow: ["slow", "clients"], threads: ["threads", "read", "write", "exec"] };
export function EventLoopLab({ variant = "simple" }: { variant?: string }) {
  return variant === "line" ? <WaitLineLab /> : <LoopLab variant={variant} />;
}
function LoopLab({ variant = "simple" }: { variant?: string }) {
  const start = LOOP[variant] ?? LOOP.simple;
  const [p, setP] = useState(start);
  const [base, setBase] = useState<{ p50: number; p99: number; max: number; rate: number } | null>(null);
  const set = (k: keyof LoopParams) => (v: number) => setP({ ...p, [k]: v });
  const r = runLoop(p);
  const end = Math.max(...r.requests.map((x) => x.replied), 1);
  const rows = Math.min(p.clients, 12);
  const pos = (a: number, b: number) => ({ left: `${(a / end) * 100}%`, width: `${((b - a) / end) * 100}%` });
  const shown = r.requests.slice(0, 700);
  const rate = Math.round((r.requests.length / end) * 1e6);
  const busy = Math.min(100, Math.round((r.busyUs / end) * 100));
  // What a request takes when nobody else is there: the network and its own work.
  const alone = p.rttUs + p.readUs + p.execUs + p.writeUs;
  const slowOnes = r.requests.filter((q) => q.replied - q.sent > alone * 2).length;
  const sliders: Record<string, ReactNode> = {
    clients: <Range label="Clients" value={p.clients} min={1} max={60} onChange={set("clients")} />,
    exec: <Range label="Time to run one command" value={p.execUs} min={1} max={60} unit=" µs" onChange={set("execUs")} />,
    slow: <Range label="One slow command (0 = none)" value={p.slowUs / 1000} min={0} max={20} step={0.5} unit=" ms" onChange={(v) => setP({ ...p, slowUs: v * 1000 })} />,
    threads: <Range label="Threads (io-threads)" value={p.ioThreads} min={1} max={8} onChange={set("ioThreads")} />,
    read: <Range label="Time to read one request" value={p.readUs} min={1} max={40} unit=" µs" onChange={set("readUs")} />,
    write: <Range label="Time to send one reply" value={p.writeUs} min={1} max={40} unit=" µs" onChange={set("writeUs")} />,
    net: <Range label="Time in the network, there and back" value={p.rttUs} min={20} max={1000} step={20} unit=" µs" onChange={set("rttUs")} />,
  };
  const main = LOOP_MAIN[variant] ?? LOOP_MAIN.simple;
  const draw = (ids: string[]) => ids.map((k) => <Fragment key={k}>{sliders[k]}</Fragment>);
  return (
    <LabFrame id="event-loop" onReset={() => (setP(start), setBase(null))}>
      <div className="row">{draw(main)}</div>
      <details className="reveal" style={{ margin: 0, maxWidth: "none" }}>
        <summary>More settings</summary>
        <div className="row">{draw(Object.keys(sliders).filter((k) => !main.includes(k)))}</div>
      </details>
      <p className="small muted" style={{ margin: 0 }}>
        1 ms (millisecond) is 1,000 µs (microseconds).{" "}
        {(variant === "threads" || p.ioThreads > 1) && (p.ioThreads === 1 ? "With 1 thread, the main thread does everything." : `With ${p.ioThreads} threads, the main thread runs the commands and ${p.ioThreads === 2 ? "1 helper reads and sends" : `${p.ioThreads - 1} helpers read and send`}.`)}
      </p>
      <div className="tl" role="img" aria-label={`Timeline of ${r.requests.length} requests from ${p.clients} clients in ${ms(end)}. Half of the requests took at most ${ms(r.p50)}, and the slowest took ${ms(r.max)}.`}>
        <div className="tl-row main-row">
          <span>main thread</span>
          <div className="lane">
            {shown.map((q, i) => (
              <i key={i} className={q.slow ? "slow" : "exec"} style={pos(q.execStart, q.execEnd)} />
            ))}
          </div>
        </div>
        {Array.from({ length: rows }, (_, c) => (
          <div key={c} className="tl-row">
            <span>client {c + 1}</span>
            <div className="lane">
              {shown
                .filter((q) => q.client === c)
                .map((q, i) => (
                  <span key={i}>
                    <i className="net" style={pos(q.sent, q.arrived)} />
                    <i className="wait" style={pos(q.arrived, q.execStart)} />
                    <i className={q.slow ? "slow" : "exec"} style={pos(q.execStart, q.execEnd)} />
                    <i className="net" style={pos(q.execEnd, q.replied)} />
                  </span>
                ))}
            </div>
          </div>
        ))}
      </div>
      <div className="legend" style={{ margin: 0 }}>
        <span>
          <i style={{ background: "var(--network-soft)" }} />
          on its way, there or back
        </span>
        <span>
          <i style={{ background: "var(--fail-soft)", boxShadow: "inset 0 0 0 1px var(--fail)" }} />
          waiting for the main thread
        </span>
        <span>
          <i style={{ background: "var(--server)" }} />
          the command runs
        </span>
        <span>
          <i style={{ background: "var(--fail)" }} />
          the slow command runs
        </span>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Time goes from left to right, {ms(end)} in total. The top row shows when the main thread runs commands. Each row below follows the requests of one client.
        {p.clients > rows && ` The other ${p.clients - rows} clients are counted, but not drawn.`}
        {r.requests.length > shown.length && " Only the first 700 requests are drawn."}
      </p>
      <Stats
        items={[
          ["Half of the requests took at most (p50)", ms(r.p50), r.p50 > alone * 2 ? "bad" : undefined],
          ["99 of 100 requests took at most (p99)", ms(r.p99), r.p99 > alone * 2 ? "bad" : undefined],
          ["The slowest request took", ms(r.max), r.max > alone * 2 ? "bad" : undefined],
          ["Slow requests", `${slowOnes.toLocaleString("en-US")} of ${r.requests.length.toLocaleString("en-US")}`, slowOnes ? "bad" : undefined],
          ["Requests per second in this model", rate.toLocaleString("en-US")],
          ["Time the main thread is busy", `${busy}%`, busy >= 90 ? "bad" : undefined],
        ]}
      />
      <p className="small" style={{ margin: 0 }}>
        A request with nobody else around would take about {ms(alone)}. If it takes more than twice as long, the lab counts it as slow.{" "}
        {busy >= 90 ? "The main thread has almost no free time left, so more clients only make each other wait." : `The main thread still has ${100 - busy}% of its time free.`}
      </p>
      <div className="row">
        <Btn onClick={() => setBase({ p50: r.p50, p99: r.p99, max: r.max, rate })}>Keep these numbers to compare</Btn>
        <span className="small muted" aria-live="polite">
          {base ? `Kept before: p50 ${ms(base.p50)}, p99 ${ms(base.p99)}, slowest ${ms(base.max)}, ${base.rate.toLocaleString("en-US")} requests per second.` : "Then move a slider and see what changes."}
        </span>
      </div>
    </LabFrame>
  );
}

/* ------------------------------------------------------------ replication */

const some = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function ReplicationLab({ variant = "" }: { variant?: string }) {
  if (variant === "fullsync") return <FullSyncLab />;
  if (variant === "lag") return <LagLab />;
  if (variant === "wait") return <ReplWaitLab />;
  return <PsyncLab variant={variant} />;
}
function PsyncLab({ variant }: { variant: string }) {
  const [s, go] = useReducer(replReducer, undefined, initRepl);
  const [play, setPlay] = usePlay(() => go({ type: "tick" }), 700);
  const p = s.primary;
  const max = Math.max(p.offset, ...s.replicas.map((r) => r.offset), 1);
  const from = p.backlog[0]?.from ?? p.offset;
  const several = variant === "failover" ? 4 : 3;
  const write = (n: number) => Array.from({ length: n }, (_, i) => go({ type: "write", key: `cart:${(i % 2) + 1}` }));
  const kv = (d: Record<string, number>) => Object.entries(d).map(([k, v]) => `${k}=${v}`).join("  ");
  const heir = s.replicas.some((r) => r.state === "online");
  return (
    <LabFrame id="replication" onReset={() => (setPlay(false), go({ type: "reset" }))}>
      <div className="row">
        <Btn kind="primary" onClick={() => write(1)}>
          Make 1 change
        </Btn>
        <Btn onClick={() => write(several)}>Make {several} changes</Btn>
        <Btn onClick={() => go({ type: "tick" })}>Next step (0.1 s)</Btn>
        <Btn onClick={() => setPlay(!play)}>{play ? "Stop the clock" : "Let the clock run"}</Btn>
        <Btn kind="danger" onClick={() => go({ type: "failover" })} disabled={!heir}>
          Crash the primary
        </Btn>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {play ? "The clock is running." : 'The clock stands still. Changes only travel when you press "Next step (0.1 s)" or "Let the clock run".'}
        {heir ? "" : " You can't crash the primary now, because no replica is connected with a complete copy. None could take over."}
      </p>
      <Range label={`Size of the backlog, room for ${some(Math.floor(p.backlogSize / CMD_BYTES), "change")}`} value={p.backlogSize} min={60} max={900} step={30} unit=" bytes" onChange={(size) => go({ type: "backlog", size })} />
      <div className="node">
        <header>
          <b>{p.id}</b>
          <span className="tag">primary</span>
        </header>
        <dl>
          <dt>data</dt>
          <dd>{kv(p.data)}</dd>
          <dt>offset (last byte)</dt>
          <dd>{p.offset}</dd>
          <dt>replication ID</dt>
          <dd>{p.replid}</dd>
          <dt>second ID</dt>
          <dd>{p.second >= 0 ? `${p.replid2}, for requests up to ${p.second}` : "none"}</dd>
        </dl>
        <div className="stream" role="img" aria-label={p.backlog.length ? `The backlog holds bytes ${from} to ${p.offset}` : "The backlog is empty"}>
          <i style={{ left: `${(Math.max(0, from - 1) / max) * 100}%`, width: `${((p.offset - Math.max(0, from - 1)) / max) * 100}%` }} />
        </div>
        <p className="small muted" style={{ margin: "5px 0 0" }}>
          {p.backlog.length ? `The coloured part of the bar is the backlog: bytes ${from} to ${p.offset}. The primary can send these again.` : "The backlog is empty, because there was no change yet."}
        </p>
      </div>
      <div className="cols2">
        {s.replicas.map((r) => {
          const crashed = r.last === "crashed";
          const known = r.replid === "?" ? "none, the copy is not complete" : r.replid;
          return (
            <div key={r.id} className={`node ${r.link === "down" ? "down" : "rep"}`}>
              <header>
                <b>{r.id}</b>
                <span className={`tag ${r.state === "online" ? "ok" : "bad"}`}>{r.state === "online" ? "replica, connected" : r.state === "sync" ? "replica, full sync" : crashed ? "old primary, crashed" : "replica, not connected"}</span>
              </header>
              <dl>
                <dt>data</dt>
                <dd>{kv(r.data)}</dd>
                <dt>offset (last byte)</dt>
                <dd>
                  {r.offset} {r.replid === p.replid && p.offset > r.offset ? `(${some(p.offset - r.offset, "byte")} behind)` : ""}
                </dd>
                <dt>replication ID</dt>
                <dd>{known}</dd>
                <dt>on the way</dt>
                <dd>{r.transfer ? `all the data, ${some(r.transfer.left, "step")} left` : r.inflight.length ? some(r.inflight.length, "change") : "nothing"}</dd>
              </dl>
              <div className="stream" aria-hidden>
                <i style={{ left: 0, width: `${(r.offset / max) * 100}%`, background: "var(--replica)" }} />
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <Range label={`Delay to ${r.id}`} value={r.delay} min={1} max={8} unit={r.delay === 1 ? " step" : " steps"} onChange={(delay) => go({ type: "delay", id: r.id, delay })} />
                {r.link === "up" ? (
                  <Btn onClick={() => go({ type: "disconnect", id: r.id })}>Disconnect {r.id}</Btn>
                ) : (
                  <Btn onClick={() => go({ type: "reconnect", id: r.id })}>{crashed ? `Bring ${r.id} back as a replica` : `Reconnect ${r.id}`}</Btn>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <Log entries={s.log} unit={(t) => `${(t / 10).toFixed(1)} s`} />
    </LabFrame>
  );
}

/* ---------------------------------------------------------------- cluster */

const own = (id: string) => `own-${"ABCDEF".indexOf(id[0])}`;
const ROOM = 60;

/** Every request and every reply, in order. After ASK, the client sends ASKING first. */
function talk(op: "SET" | "GET", key: string, hops: Hop[]): { to: string; line: string; reply: string; kind: Hop["kind"]; note: string }[] {
  const line = op === "SET" ? `SET ${key} v` : `GET ${key}`;
  return hops.flatMap((h, i) => {
    const note = h.kind === "MOVED" ? "The client corrects its table and asks the server that was named." : h.kind === "ASK" ? "The client goes there for this one command. It does not change its table." : "";
    const ask = { to: h.node, line: "ASKING", reply: "OK", kind: "ok" as const, note: "" };
    const step = { to: h.node, line, reply: h.reply, kind: h.kind, note };
    return hops[i - 1]?.kind === "ASK" ? [ask, step] : [step];
  });
}

export function ClusterLab({ variant = "slots" }: { variant?: string }) {
  const migrate = variant === "migrate";
  /** The version about a small cluster in which servers stop. */
  const stopping = variant === "stop";
  const [s, go] = useReducer(clusterReducer, undefined, initCluster);
  const [key, setKey] = useState(migrate ? "{m}:1" : "user:1");
  const [path, setPath] = useState<{ op: "SET" | "GET"; key: string; hops: Hop[] } | null>(null);
  const slot = keySlot(key);
  const owner = ownerOf(s.ranges, slot);
  const health = clusterHealth(s);
  const send = (op: "SET" | "GET", k = key) => {
    const r = route(s, op, k, op === "SET" ? "v" : undefined);
    go({ type: "set", state: r.state });
    setPath({ op, key: k, hops: r.hops });
    const m = /^(.*?)(\d+)$/.exec(k);
    if (op === "SET" && k === key && m) setKey(`${m[1]}${Number(m[2]) + 1}`);
  };
  const saveTen = () => {
    let st = s;
    for (let i = 1, left = 10; left; i++) {
      if (`user:${i}` in st.keys) continue;
      st = route(st, "SET", `user:${i}`, "v").state;
      left--;
    }
    go({ type: "set", state: st });
    setPath(null);
  };
  const targets = primaries(s).filter((n) => n.up && n.id !== owner).map((n) => n.id);
  const [to, setTo] = useState("C");
  const dest = targets.includes(to) ? to : (targets[0] ?? "");
  const stored = Object.keys(s.keys);
  const holder = (k: string) => (s.migrating?.moved.includes(k) ? s.migrating.to : ownerOf(s.ranges, keySlot(k)));
  const stale = JSON.stringify(s.clientMap) !== JSON.stringify(s.ranges);
  const waiting = s.migrating ? stored.filter((k) => keySlot(k) === s.migrating?.slot && !s.migrating.moved.includes(k)).length : 0;
  const allUp = primaries(s).every((n) => n.up);
  const full = stored.length >= ROOM;
  const why = !key ? "Type a key first." : full ? `The lab is full: it has room for ${ROOM} keys.` : "";
  return (
    <LabFrame id="cluster" onReset={() => (go({ type: "reset" }), setPath(null), setKey(migrate ? "{m}:1" : "user:1"))}>
      <div className="row end">
        <Field label="Key" size="w-m" value={key} maxLength={120} onChange={(e) => setKey(e.target.value)} />
        <Btn kind="primary" onClick={() => send("SET")} disabled={!key || full}>
          Save it (SET)
        </Btn>
        <Btn onClick={() => send("GET")} disabled={!key}>
          Read it (GET)
        </Btn>
        {!migrate && (
          <Btn onClick={saveTen} disabled={stored.length + 10 > ROOM}>
            Save 10 keys
          </Btn>
        )}
      </div>
      {why && (
        <p className="small muted" style={{ margin: 0 }}>
          {why}
        </p>
      )}
      {key && (
        <p style={{ margin: 0, overflowWrap: "anywhere" }} aria-live="polite">
          CRC16 of <span className="mono">{hashedPart(key)}</span> is {crc16(hashedPart(key)).toLocaleString("en-US")}. Divide it by 16,384, and the rest is <strong>{slot}</strong>. So this key is in slot {slot}, and that slot belongs to server <strong>{owner ?? "none"}</strong>.
          {hashedPart(key) !== key ? " Only the text between the braces { } counts." : ""}
        </p>
      )}
      <div>
        <div className="slots" role="img" aria-label={`Who has which slots: ${s.ranges.map((r) => `${r.owner} has ${r.from} to ${r.to}`).join(", ")}`}>
          {s.ranges.map((r) => (
            <div key={r.from} className={s.nodes.find((n) => n.id === r.owner)?.up ? own(r.owner) : "own-x"} style={{ width: `${((r.to - r.from + 1) / SLOTS) * 100}%` }}>
              {r.to - r.from > 600 ? r.owner : ""}
            </div>
          ))}
        </div>
        <div className="pin" aria-hidden>
          <i style={{ left: `${(slot / SLOTS) * 100}%` }} />
        </div>
        <div className="alloc-h" style={{ margin: 0 }}>
          <span>slot 0</span>
          <span>slot 16383</span>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          The bar shows all slots and the server that each one belongs to. The small arrow shows the slot of your key.
        </p>
      </div>
      {path && (
        <div className="panel" aria-live="polite">
          <h4>
            What the client and the servers said for {path.op} {path.key}
          </h4>
          <ol className="log">
            {talk(path.op, path.key, path.hops).map((h, i) => (
              <li key={i}>
                <span className="mono small">
                  Client to {h.to}: {h.line}
                </span>
                <span className={`mono small ${h.kind === "ok" ? "good" : h.kind === "down" ? "bad" : ""}`}>
                  {h.kind === "down" && !h.reply.startsWith("(") ? `${h.to} doesn't answer: ${h.reply}` : `${h.to} answers: ${h.reply}`}
                </span>
                {h.note && <span className="muted small">{h.note}</span>}
              </li>
            ))}
          </ol>
        </div>
      )}
      {!migrate && !stopping && (
        <div className="row">
          <Btn onClick={() => go({ type: "addNode" })} disabled={s.next >= 6}>
            Add a server
          </Btn>
          <Btn onClick={() => go({ type: "rebalance" })} disabled={!allUp}>
            Share the slots equally
          </Btn>
          {s.next >= 6 && <span className="muted small">The lab has room for six primaries.</span>}
        </div>
      )}
      {migrate && (
        <div className="row end">
          {!s.migrating ? (
            <>
              <Pick label={`Move slot ${slot} to server`} size="w-m" value={dest} options={targets} onChange={setTo} />
              <Btn onClick={() => go({ type: "startMove", slot, to: dest })} disabled={!dest}>
                Start the move
              </Btn>
              {!dest && <span className="muted small">No other primary is running, so there is nowhere to move it.</span>}
            </>
          ) : (
            <>
              <span>
                Slot {s.migrating.slot} is moving from {s.migrating.from} to {s.migrating.to}. {waiting ? `${some(waiting, "key")} still on ${s.migrating.from}: move ${waiting === 1 ? "it" : "them"} before you finish.` : `${s.migrating.from} has no more keys in this slot, so you can finish.`}
              </span>
              <Btn onClick={() => go({ type: "moveKey" })} disabled={!waiting}>
                Move one key
              </Btn>
              <Btn onClick={() => go({ type: "finishMove" })} disabled={!!waiting}>
                Finish the move
              </Btn>
            </>
          )}
        </div>
      )}
      <Stats
        items={[
          ...(stopping
            ? ([
                ["Cluster state", health.ok ? "ok" : "fail", health.ok ? "good" : "bad"],
                ["Slots with a running server", health.covered.toLocaleString("en-US"), health.covered < SLOTS ? "bad" : undefined],
              ] as [string, string, ("good" | "bad")?][])
            : []),
          ["Keys saved", stored.length],
          ["The client's slot table", stale ? "out of date" : "up to date", stale ? "bad" : undefined],
        ]}
      />
      <p className="small muted" style={{ margin: 0 }}>
        {stopping ? `${health.why} ` : ""}
        {stale ? "The client still has the old table. The next MOVED answer will correct it." : ""}
      </p>
      {stopping && (
        <label className="check">
          <input type="checkbox" checked={s.fullCoverage} onChange={(e) => go({ type: "coverage", on: e.target.checked })} />
          <span>Stop the whole cluster if one slot has no server (cluster-require-full-coverage)</span>
        </label>
      )}
      <div className="grid-keys" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))" }}>
        {primaries(s).map((n) => {
          const mine = stored.filter((k) => holder(k) === n.id);
          const stop = (x: { id: string; up: boolean }) =>
            stopping && (
              <Btn kind="quiet" onClick={() => go({ type: "toggle", id: x.id })}>
                {x.up ? "Stop" : "Start"} {x.id}
              </Btn>
            );
          return (
            <div key={n.id} className={`node ${n.up ? "" : "down"}`}>
              <header>
                <b>
                  <span className={`swatch ${n.up ? own(n.id) : "own-x"}`} />
                  {n.id}
                </b>
                {stop(n)}
              </header>
              <p className="small muted" style={{ margin: "0 0 6px" }}>
                Primary{n.up ? "" : ", stopped"}. {some(slotsOf(s, n.id), "slot").replace(/^\d+/, (d) => Number(d).toLocaleString("en-US"))}, {some(mine.length, "key")}
              </p>
              <div className="chips">
                {mine.slice(0, 12).map((k) => (
                  <button key={k} type="button" className="chip" onClick={() => send("GET", k)} aria-label={`Read ${k}`}>
                    {k}
                  </button>
                ))}
                {mine.length > 12 && <span className="muted small">and {mine.length - 12} more</span>}
              </div>
              {s.nodes
                .filter((x) => x.primary === n.id)
                .map((x) => (
                  <div key={x.id} className="row" style={{ marginTop: 8, justifyContent: "space-between" }}>
                    <span className="small" style={{ color: x.up ? "var(--replica)" : "var(--fail)" }}>
                      {x.id}: replica of {n.id}
                      {x.up ? "" : ", stopped"}
                    </span>
                    {stop(x)}
                  </div>
                ))}
            </div>
          );
        })}
      </div>
      {!!stored.length && (
        <p className="small muted" style={{ margin: 0 }}>
          Press a key above to read it.
        </p>
      )}
      <Log entries={s.log} />
    </LabFrame>
  );
}
