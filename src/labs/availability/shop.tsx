"use client";
import { useReducer, useState } from "react";
import { Btn, LabFrame, Log, Range, Seg, Stats } from "@/components/ui";
import { connections, counts, KEYS, moved, owners, type Way } from "@/sims/keyshare";
import { initShop, look, MAX_RAM, shopReducer } from "@/sims/shop";

const pct = (n: number) => `${Math.round(n * 100)}%`;
const k = (n: number) => `${Math.round(n).toLocaleString("en-US")}k`;

/** The growing shop: the learner decides each month what to buy. */
export function ShopLab() {
  const [s, go] = useReducer(shopReducer, undefined, initShop);
  const v = look(s);
  const bars: [string, number][] = [["Memory", v.memory], ["Main thread", v.cpu]];
  return (
    <LabFrame id="growth" title="A shop that grows" onReset={() => go("reset")}>
      <p style={{ margin: 0 }}>
        Month {s.month}. The shop sends {k(v.ops)} commands in a second and has {v.data.toFixed(0)} GB of data. It runs on {v.servers === 1 ? "1 server" : `${v.servers} servers`}: {s.shards === 1 ? "1 primary" : `${s.shards} primaries`}
        {s.replicas ? ` with ${s.replicas} replica${s.replicas === 1 ? "" : "s"} each` : ""}. Every server has {s.ram} GB.
      </p>
      <div className="row">
        <Btn kind="primary" onClick={() => go("month")} disabled={s.month >= 12}>
          Next month
        </Btn>
        <Btn onClick={() => go("bigger")} disabled={s.ram >= MAX_RAM}>
          Twice the memory
        </Btn>
        <Btn onClick={() => go("replica")} disabled={s.replicas >= 3}>
          One more replica
        </Btn>
        <Btn onClick={() => go("reads")} disabled={!s.replicas}>
          {s.readReplicas ? "Read from the primary only" : "Read from replicas, too"}
        </Btn>
        <Btn onClick={() => go("primaries")} disabled={s.shards >= 12}>
          {s.shards === 1 ? "Change to a cluster" : "One more primary"}
        </Btn>
      </div>
      <div className="bars av-bars">
        {bars.map(([name, used]) => (
          <div key={name} className="bar">
            <span>{name}</span>
            <span className="t" role="img" aria-label={`${name} of the busiest server: ${pct(used)}`}>
              <i className={used > 1 ? "over" : ""} style={{ width: `${Math.min(100, used * 100)}%` }} />
            </span>
            <span className="v">{pct(used)}</span>
          </div>
        ))}
      </div>
      <Stats
        items={[
          ["Commands answered in a second", `${k(v.served)} of ${k(v.ops)}`, v.cpu > 1 ? "bad" : "good"],
          ["A normal answer takes", v.latency === Infinity ? "longer and longer" : `${(v.latency / 1000).toFixed(2)} ms`, v.latency === Infinity ? "bad" : undefined],
          ["If a server breaks", v.survives ? "a replica takes over" : "the shop stops", v.survives ? "good" : "bad"],
          ["Servers to pay for", v.servers],
        ]}
      />
      <p className={`verdict ${v.ok ? "ok" : "no"}`} style={{ margin: 0 }} aria-live="polite">
        {v.memory > 1 ? "The memory is too small. Redis has to delete keys or refuse changes." : v.cpu > 1 ? "The main thread is full. The line of waiting commands gets longer and longer." : v.memory > 0.8 || v.cpu > 0.8 ? "It still fits, but there isn't much room for next month." : "Everything fits."}
      </p>
      <Log entries={s.log} />
    </LabFrame>
  );
}

const WAYS: [Way, string][] = [["modulo", "Divide and take the rest"], ["ring", "A ring"], ["slots", "Slots, as in a cluster"]];
/** Three ways to share keys, and how many of them move for a new server. */
export function ShareLab() {
  const [way, setWay] = useState<Way>("modulo");
  const [n, setN] = useState(4);
  const [programs, setPrograms] = useState(20);
  const [pool, setPool] = useState(10);
  const own = counts(owners(way, n), n);
  const gone = moved(way, n, n + 1);
  const most = Math.max(...own);
  return (
    <LabFrame id="growth" title="Share 1,000 keys" onReset={() => (setWay("modulo"), setN(4), setPrograms(20), setPool(10))}>
      <Seg named label="How does the program choose the server?" value={way} options={WAYS} onChange={setWay} />
      <div className="row">
        <Range label="Number of servers" value={n} min={3} max={12} onChange={setN} />
        <Range label="Copies of the program" value={programs} min={1} max={200} onChange={setPrograms} />
        <Range label="Connections to each server" value={pool} min={1} max={50} onChange={setPool} />
      </div>
      <div className="bars">
        {own.map((c, i) => (
          <div key={i} className="bar">
            <span>Server {i + 1}</span>
            <span className="t" role="img" aria-label={`Server ${i + 1}: ${c} keys`}>
              <i style={{ width: `${(c / most) * 100}%` }} />
            </span>
            <span className="v">{c}</span>
          </div>
        ))}
      </div>
      <Stats
        items={[
          [`Keys that move for server ${n + 1}`, `${gone} of ${KEYS.toLocaleString("en-US")}`, gone > KEYS / 2 ? "bad" : "good"],
          ["The fewest possible", `about ${Math.round(KEYS / (n + 1))}`],
          ["Open connections on each server", connections(programs, pool).toLocaleString("en-US")],
          ["Open connections of each program", (n * pool).toLocaleString("en-US")],
        ]}
      />
      <p className="small muted" style={{ margin: 0 }}>
        {way === "modulo" ? "Server = a number from the name, divided by the number of servers. Take the rest." : way === "ring" ? "Each server stands at 160 places on a ring. A key goes to the next server on the ring." : "The slot never changes. A new server gets an equal part of the slots."}
      </p>
    </LabFrame>
  );
}
