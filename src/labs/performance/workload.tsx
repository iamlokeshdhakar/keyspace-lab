"use client";
import { useMemo, useReducer, useState } from "react";
import { Btn, LabFrame, Log, Pick, Range, Seg, Stats } from "@/components/ui";
import { BENCH_CMDS, BENCH_DEFAULT, runBench, type BenchParams } from "@/sims/bench";
import { BIG_KEY, commandstats, DEFAULT_HOT, DEFAULT_QUEUE, initSlow, md1WaitUs, offeredLoad, runHotkeys, runQueue, SLOW_COMMANDS, slowReducer, type HotParams, type Loop, type QueueParams } from "@/sims/workload";
import { plural } from "@/lib/words";

const us = (n: number) => (n >= 1000 ? `${(n >= 10000 ? Math.round(n / 1000).toLocaleString("en-US") : (n / 1000).toFixed(1))} ms` : `${n.toFixed(0)} µs`);
const num = (n: number) => Math.round(n).toLocaleString("en-US");

function Latency() {
  const [p, setP] = useState<QueueParams>(DEFAULT_QUEUE);
  const set = <K extends keyof QueueParams>(k: K) => (v: QueueParams[K]) => setP((x) => ({ ...x, [k]: v }));
  const r = useMemo(() => runQueue(p), [p]);
  const closed = p.loop === "closed";
  const load = offeredLoad(p);
  const top = Math.max(...r.histogram.map((b) => b.count));
  return (
    <LabFrame id="workload" title="Waiting in front of Redis" onReset={() => setP(DEFAULT_QUEUE)}>
      <div className="row">
        <Range label="Requests in a second" value={p.rate} min={1000} max={50000} step={1000} onChange={set("rate")} />
        <Range label="Time for a normal command" value={p.serviceUs} min={5} max={100} step={5} unit=" µs" onChange={set("serviceUs")} />
      </div>
      <div className="row">
        <Range label="Slow commands" value={p.slowShare} min={0} max={2} step={0.1} unit="%" onChange={set("slowShare")} />
        <Range label="Time for a slow command" value={p.slowUs / 1000} min={1} max={50} unit=" ms" onChange={(v) => set("slowUs")(v * 1000)} />
      </div>
      <div className="row end">
        <Seg<Loop> named label="Who sends the requests?" value={p.loop} options={[["open", "Real users: they come when they want"], ["closed", "A test program: it waits for each answer"]]} onChange={set("loop")} />
        {closed && <Range label="Connections of the test program" value={p.clients} min={1} max={200} onChange={set("clients")} />}
        <Btn onClick={() => set("seed")(p.seed + 1)}>Roll the dice again</Btn>
      </div>
      <Stats
        items={[
          ["Main thread is busy", `${Math.min(100, r.utilisation * 100).toFixed(0)}%`, load >= 1 ? "bad" : undefined],
          ["Answers in a second", num(r.throughput)],
          ["Average", us(r.intended.mean)],
          ["p50", us(r.intended.p50)],
          ["p99", us(r.intended.p99), r.intended.p99 > 10 * r.intended.p50 ? "bad" : undefined],
          ["p99.9", us(r.intended.p999)],
          ["Worst", us(r.intended.max)],
        ]}
      />
      {closed && (
        <div className="scroll" tabIndex={0} aria-label="What the test program sees, and what users would see">
          <table>
            <thead>
              <tr>
                <th>Who measures</th>
                <th>Requests</th>
                <th>p50</th>
                <th>p99</th>
                <th>p99.9</th>
              </tr>
            </thead>
            <tbody>
              {[["The test program, from the moment of sending", r.recorded, r.sent], ["A user, from the moment when the request was planned", r.intended, r.wanted]].map(([label, x, n]) => (
                <tr key={label as string}>
                  <td>{label as string}</td>
                  <td>{num(n as number)}</td>
                  <td>{us((x as typeof r.recorded).p50)}</td>
                  <td>{us((x as typeof r.recorded).p99)}</td>
                  <td>{us((x as typeof r.recorded).p999)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div>
        <h4 style={{ fontSize: 15, marginBottom: 8 }}>How many requests took how long</h4>
        <div className="bars">
          {r.histogram.map((b) => (
            <div key={b.upTo} className="bar">
              <span>up to {us(b.upTo)}</span>
              <span className="t">
                <i style={{ width: `${Math.max(1, (Math.log10(b.count + 1) / Math.log10(top + 1)) * 100)}%`, background: b.upTo > 4 * r.intended.p50 ? "var(--fail)" : undefined }} />
              </span>
              <span className="v">{num(b.count)}</span>
            </div>
          ))}
        </div>
        <p className="small muted" style={{ margin: "6px 0 0" }}>Short bars are drawn longer than they are. Otherwise you would not see the few slow requests next to thousands of quick ones.</p>
      </div>
      <p aria-live="polite" className={`verdict ${load >= 1 ? "no" : "ok"}`} style={{ margin: 0 }}>
        {load >= 1
          ? `The requests need ${(load * 100).toFixed(0)}% of the time that one thread has. The line gets longer and longer, and so do the waiting times.`
          : closed && r.sent < r.wanted * 0.98
            ? `The test program was too late: it never sent ${num(r.wanted - r.sent)} of the planned requests. Its own numbers don't show that.`
            : p.slowShare === 0
              ? `On average, a request waits ${r.meanWaitUs.toFixed(1)} µs for the main thread. The formula says ${md1WaitUs(p.rate, p.serviceUs).toFixed(1)} µs.`
              : `Half of the requests need at most ${us(r.intended.p50)}. But 1 of 100 needs ${us(r.intended.p99)} or more.`}
      </p>
    </LabFrame>
  );
}

const SLOW_OPTS = ["-1", "0", "1000", "10000", "100000"];
function Slowlog() {
  const [s, go] = useReducer(slowReducer, undefined, initSlow);
  return (
    <LabFrame id="workload" title="Read the slow log" onReset={() => go({ type: "reset" })}>
      <div className="row end">
        <Pick label="slowlog-log-slower-than (µs)" value={String(s.threshold)} options={SLOW_OPTS} onChange={(v) => go({ type: "threshold", value: Number(v) })} />
        <Pick label="slowlog-max-len" size="w-s" value={String(s.maxLen)} options={["128", "3", "0"]} onChange={(v) => go({ type: "maxLen", value: Number(v) })} />
        <Pick label="latency-monitor-threshold (ms)" value={String(s.latencyMs)} options={["0", "10", "100"]} onChange={(v) => go({ type: "latency", value: Number(v) })} />
      </div>
      <div className="row end">
        <Seg named label="off-cpu-tracking" value={s.offCpuTracking ? "yes" : "no"} options={[["yes", "yes"], ["no", "no"]]} onChange={(v) => go({ type: "offcpu", on: v === "yes" })} />
        <Seg named label="The computer" value={s.stealUs ? "noisy" : "quiet"} options={[["quiet", "Works only for Redis"], ["noisy", "Other programs take 30 ms away"]]} onChange={(v) => go({ type: "steal", value: v === "noisy" ? 30000 : 0 })} />
      </div>
      <div className="row" role="group" aria-label="Commands to run">
        {SLOW_COMMANDS.map((c) => (
          <Btn key={c.id} kind={c.id === "get" ? "primary" : ""} onClick={() => go({ type: "run", id: c.id })} title={c.why}>
            {c.argv.slice(0, 4).join(" ")}
            {c.argv.length > 4 ? " …" : ""}
          </Btn>
        ))}
        <Btn kind="quiet" onClick={() => go({ type: "slowlog-reset" })}>
          SLOWLOG RESET
        </Btn>
      </div>
      <div>
        <h4 style={{ fontSize: 15, marginBottom: 8 }}>SLOWLOG GET: {plural(s.entries.length, "entry", "entries")}, at most {s.maxLen}</h4>
        <div className="scroll" tabIndex={0} aria-label="Slow log entries">
          <table>
            <thead>
              <tr>
                <th>Number</th>
                <th style={{ textTransform: "none" }}>TIME IN µs</th>
                <th>Command</th>
                <th>Parts</th>
                <th style={{ textTransform: "none" }}>PROCESSOR TIME IN µs</th>
              </tr>
            </thead>
            <tbody>
              {s.entries.map((e) => (
                <tr key={e.id}>
                  <td>{e.id}</td>
                  <td>{num(e.duration)}</td>
                  <td className="mono small">{e.args.length > 6 ? `${e.args.slice(0, 4).join(" ")} … ${e.args[e.args.length - 1]}` : e.args.join(" ")}</td>
                  <td>{e.argc}</td>
                  <td>{num(e.cpu)}</td>
                </tr>
              ))}
              {!s.entries.length && (
                <tr>
                  <td colSpan={5} className="muted">
                    (empty array)
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="small muted" style={{ margin: "6px 0 0" }}>The real answer also holds the time, the address of the client and its name.</p>
      </div>
      <div className="cols2">
        <div className="panel">
          <h4>LATENCY LATEST</h4>
          <div className="wire">{Object.keys(s.latency).length ? Object.entries(s.latency).map(([ev, v]) => <div key={ev}>{`${ev}  latest ${v.latest} ms  max ${v.max} ms`}</div>) : s.latencyMs ? "(empty array)" : "(empty array), because the threshold is 0. That means off."}</div>
        </div>
        <div className="panel">
          <h4>INFO commandstats</h4>
          <div className="wire" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{commandstats(s).join("\n") || "(no commands yet)"}</div>
        </div>
      </div>
      <Stats
        items={[
          ["Commands written down so far", s.nextId],
          ["slow_command_off_cpu_events", s.offCpuEvents, s.offCpuEvents ? "bad" : undefined],
        ]}
      />
      <Log entries={s.messages} />
    </LabFrame>
  );
}

function Hotkeys() {
  const [p, setP] = useState<HotParams>(DEFAULT_HOT);
  const set = <K extends keyof HotParams>(k: K) => (v: HotParams[K]) => setP((x) => ({ ...x, [k]: v }));
  const r = useMemo(() => runHotkeys(p), [p]);
  const by = (k: (typeof r.truth)[number]) => (p.metric === "CPU" ? k.cpu : k.net);
  const total = p.metric === "CPU" ? r.allUs : r.allNet;
  const top = Math.max(1, ...r.reported.map((x) => x.value));
  /** One part of the line, to explain it: "256=51". */
  const bin = /(256)=(\d+)/.exec(r.keysizes[0]!) ?? /(\d+)=(\d+)/.exec(r.keysizes[0]!)!;
  return (
    <LabFrame id="workload" title="Which keys cost the most?" onReset={() => setP(DEFAULT_HOT)}>
      <div className="row">
        <Range label="How unequal are the keys? 0 = all the same" value={p.skew} min={0} max={1.5} step={0.1} onChange={set("skew")} />
      </div>
      <div className="row end">
        <Seg named label="METRICS" value={p.metric} options={[["CPU", "METRICS 1 CPU"], ["NET", "METRICS 1 NET"]]} onChange={set("metric")} />
        <Pick label="SAMPLE" size="w-s" value={String(p.sample)} options={["1", "10", "100"]} onChange={(v) => set("sample")(Number(v))} />
        <Pick label="COUNT" size="w-s" value={String(p.count)} options={["3", "5", "10"]} onChange={(v) => set("count")(Number(v))} />
        <Seg named label="A big key" value={p.bigKey ? "on" : "off"} options={[["on", `${BIG_KEY}, read now and then`], ["off", "No big key"]]} onChange={(v) => set("bigKey")(v === "on")} />
        <Btn onClick={() => set("seed")(p.seed + 1)}>Measure again</Btn>
      </div>
      <Stats
        items={[
          [p.metric === "CPU" ? "all-commands-all-slots-us" : "net-bytes-all-commands-all-slots", num(total)],
          ["Commands that were counted", `${num(r.sampledCommands)} of ${num(p.commands)}`],
          ["Top keys that are missing here", r.missed.length, r.missed.length ? "bad" : "good"],
        ]}
      />
      <div>
        <h4 style={{ fontSize: 15, marginBottom: 8 }}>HOTKEYS GET: {p.metric === "CPU" ? "by-cpu-time-us" : "by-net-bytes"}</h4>
        <div className="bars">
          {r.reported.map((x) => {
            const real = r.truth.find((t) => t.key === x.key)!;
            return (
              <div key={x.key} className="bar wide">
                <span className="mono small">
                  {x.key} <span className="muted">really number {r.truth.indexOf(real) + 1}, with {((by(real) / total) * 100).toFixed(1)}%</span>
                </span>
                <span className="t">
                  <i style={{ width: `${(x.value / top) * 100}%` }} />
                </span>
                <span className="v">{num(x.value)}</span>
              </div>
            );
          })}
        </div>
      </div>
      <p aria-live="polite" style={{ margin: 0 }}>
        {r.missed.length ? `Missing: ${r.missed.join(", ")}. Redis counted only 1 of ${p.sample} commands, and by chance too few of these keys.` : p.sample > 1 ? `Redis counted only 1 of ${p.sample} commands. So multiply each number by ${p.sample} before you compare it with the total.` : "Redis counted every command, so the order is right."}{" "}
        {p.bigKey ? `Only 1 of 1,000 commands reads ${BIG_KEY}, but it costs ${((by(r.truth.find((t) => t.key === BIG_KEY)!) / total) * 100).toFixed(0)}% of all ${p.metric === "CPU" ? "time" : "bytes"}.` : ""}
      </p>
      <div className="panel">
        <h4>INFO keysizes for the same keys</h4>
        <div className="wire" style={{ overflowWrap: "anywhere" }}>
          {r.keysizes.map((l) => (
            <div key={l}>{l}</div>
          ))}
        </div>
        <p className="small muted" style={{ margin: "6px 0 0" }}>{bin[0]} means: {plural(Number(bin[2]), "string has", "strings have")} {num(Number(bin[1]))} to {num(2 * Number(bin[1]) - 1)} bytes.</p>
      </div>
    </LabFrame>
  );
}

const PIPES = ["1", "10", "100"] as const;
const BYTES: [string, string][] = [["100", "100 bytes"], ["1000", "1 KB"], ["10000", "10 KB"], ["100000", "100 KB"]];
const LIMITS = {
  way: "Neither Redis nor the network is full. The connections spend their time waiting for the way. More connections or a pipeline bring more commands.",
  thread: "The main thread is full. More connections only make the line longer. Quicker commands, a pipeline or a second server help.",
  line: "The network is full. Smaller values help. A quicker processor doesn't.",
};
/** A benchmark that is calculated from costs that were measured once. */
function Bench() {
  const [p, setP] = useState<BenchParams>(BENCH_DEFAULT);
  const set = <K extends keyof BenchParams>(k: K) => (v: BenchParams[K]) => setP((x) => ({ ...x, [k]: v }));
  const r = useMemo(() => runBench(p), [p]);
  const own = BENCH_CMDS[p.cmd].reply === undefined;
  const top = r.p99;
  return (
    <LabFrame id="workload" title="A calculated benchmark" onReset={() => setP(BENCH_DEFAULT)}>
      <div className="row end">
        <Pick label="Command" value={BENCH_CMDS[p.cmd].name} options={Object.values(BENCH_CMDS).map((c) => c.name)} onChange={(v) => set("cmd")(Object.keys(BENCH_CMDS).find((k) => BENCH_CMDS[k].name === v)!)} />
        <Range label="Connections" value={p.clients} min={1} max={500} onChange={set("clients")} />
        <Range label="Commands in total" value={p.commands} min={10000} max={1000000} step={10000} onChange={set("commands")} />
      </div>
      <Seg named label="Commands in one trip" value={String(p.pipeline)} options={PIPES.map((x) => [x, x] as const)} onChange={(v) => set("pipeline")(Number(v))} />
      {own && <Seg named label="Size of a value" value={String(p.bytes)} options={BYTES} onChange={(v) => set("bytes")(Number(v))} />}
      <div className="row end">
        <Range label="The way there and back" value={p.rttUs} min={20} max={2000} step={20} unit=" µs" onChange={set("rttUs")} />
        <Seg named label="Network" value={String(p.mbit)} options={[["1000", "1 Gbit/s"], ["10000", "10 Gbit/s"]]} onChange={(v) => set("mbit")(Number(v))} />
        <Seg named label="Processor of the server" value={String(p.cpu)} options={[["0.5", "half as fast"], ["1", "normal"], ["2", "twice as fast"]]} onChange={(v) => set("cpu")(Number(v))} />
      </div>
      <Stats
        items={[
          ["Commands in a second", num(r.perSec)],
          ["Average time", us(r.avg)],
          ["p50", us(r.p50)],
          ["p95", us(r.p95)],
          ["p99", us(r.p99)],
          ["Time for all commands", r.seconds < 10 ? `${r.seconds.toFixed(2)} s` : `${Math.round(r.seconds).toLocaleString("en-US")} s`],
        ]}
      />
      <div className="bars" role="img" aria-label={`The main thread is busy ${Math.round(r.thread * 100)}% of the time, and the network is ${Math.round(r.line * 100)}% full.`}>
        {([["Main thread", r.thread], ["Network", r.line]] as const).map(([t, v]) => (
          <div key={t} className="bar">
            <span>{t}</span>
            <span className="t">
              <i style={{ width: `${v * 100}%`, background: v > 0.85 ? "var(--fail)" : undefined }} />
            </span>
            <span className="v">{v < 0.01 ? "under 1" : Math.round(v * 100)}%</span>
          </div>
        ))}
      </div>
      <p style={{ margin: 0 }} aria-live="polite">
        {LIMITS[r.limit]}
        {top > 5000 ? " Look at the times: they are long, because every command waits in a line." : ""}
      </p>
      <p className="small muted" style={{ margin: 0 }}>Calculated, not measured. It is good for comparing, not for planning your server.</p>
    </LabFrame>
  );
}

export function WorkloadLab({ variant = "" }: { variant?: string }) {
  if (variant === "slowlog") return <Slowlog />;
  if (variant === "hotkeys") return <Hotkeys />;
  if (variant === "bench") return <Bench />;
  return <Latency />;
}
