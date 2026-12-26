"use client";
import { useReducer, useState } from "react";
import { Btn, Field, LabFrame, Log, Pick, Range, Seg, Stats } from "@/components/ui";
import { keySlot } from "@/sims/cluster";
import { busCopies, HARD, initPubsub, pubsubReducer, shardedReply, shardOfChannel, SOFT } from "@/sims/pubsub";
import { plural } from "@/lib/words";

const size = (kb: number) => (kb >= 1024 ? `${(kb / 1024).toFixed(kb % 1024 ? 1 : 0)} MB` : `${kb} KB`);
const last = (xs: string[], n = 8) => (xs.length > n ? `… ${xs.slice(-n).join(" ")}` : xs.join(" ") || "nothing yet");

export function PubsubBench() {
  const [s, go] = useReducer(pubsubReducer, undefined, initPubsub);
  const [channel, setChannel] = useState("orders");
  const [kb, setKb] = useState("100");
  const publish = (times: number) => go({ type: "publish", channel, kb: Number(kb), times });
  return (
    <LabFrame id="messaging" title="Tell everybody who listens" onReset={() => go({ type: "reset" })}>
      <div className="row end">
        <Pick label="Channel" size="w-m" value={channel} options={["orders", "ordinary", "news"]} onChange={setChannel} />
        <Pick label="Message size, KB" size="w-m" value={kb} options={["1", "100", "1024"]} onChange={setKb} />
        <Btn kind="primary" onClick={() => publish(1)}>
          PUBLISH
        </Btn>
        <Btn onClick={() => publish(10)}>PUBLISH 10 times</Btn>
        <Btn onClick={() => go({ type: "tick", seconds: 30 })}>Wait 30 s</Btn>
      </div>
      <Stats
        items={[
          ["Last PUBLISH reply", s.receivers === null ? "none yet" : s.receivers, s.receivers === 0 ? "bad" : undefined],
          ["Messages sent", s.next - 1],
          ["Kept by Pub/Sub", 0],
          ["Kept by the stream", s.stream.length],
        ]}
      />
      <div className="cols3">
        {s.subs.map((x) => (
          <div key={x.name} className={`node ${x.online ? "" : "down"}`}>
            <header>
              <b>{x.name}</b>
              <span className={`tag ${x.online && !x.stuck ? "ok" : "bad"}`}>{x.online ? (x.stuck ? "not reading" : "listening") : "away"}</span>
            </header>
            <dl>
              <dt>Subscribed</dt>
              <dd>{[...x.channels, ...x.patterns.map((p) => `pattern ${p}`)].join(", ")}</dd>
              <dt>Got</dt>
              <dd>{last(x.got)}</dd>
              <dt>Waiting in Redis</dt>
              <dd>
                {size(x.buffer)} of {size(HARD)}
              </dd>
            </dl>
            <div className="bar" style={{ gridTemplateColumns: "minmax(0, 1fr)", marginBottom: 10 }}>
              <span className="t">
                <i style={{ width: `${Math.min(100, (x.buffer / HARD) * 100)}%`, background: x.buffer >= SOFT ? "var(--fail)" : undefined }} />
              </span>
            </div>
            <div className="row">
              <Btn onClick={() => go({ type: "online", name: x.name })} aria-label={`${x.online ? "Disconnect" : "Reconnect"} ${x.name}`}>
                {x.online ? "Disconnect" : "Reconnect"}
              </Btn>
              <Btn onClick={() => go({ type: "stuck", name: x.name })} disabled={!x.online} aria-label={`${x.stuck ? "Resume" : "Stall"} ${x.name}`}>
                {x.stuck ? "Read again" : "Stop reading"}
              </Btn>
            </div>
          </div>
        ))}
      </div>
      <div className="panel">
        <h4>The same messages, also in a stream</h4>
        <p>
          One reader remembers the last entry that it has read, and asks for everything after it. It is {s.reader.online ? "online" : "away"}, at entry {s.reader.last} of {s.stream.length}.
        </p>
        <Btn onClick={() => go({ type: "reader" })}>{s.reader.online ? "Disconnect the stream reader" : "Reconnect the stream reader"}</Btn>
      </div>
      <Log entries={s.log} unit={(t) => `${t} s`} />
    </LabFrame>
  );
}

export function ShardedBench() {
  const [channel, setChannel] = useState("chat:{room7}");
  const [shape, setShape] = useState({ shards: 3, replicas: 1 });
  const [mode, setMode] = useState<"PUBLISH" | "SPUBLISH">("PUBLISH");
  const [rate, setRate] = useState(1000);
  const [from, setFrom] = useState(0);
  const sharded = mode === "SPUBLISH";
  const node = Math.min(from, shape.shards - 1);
  const owner = shardOfChannel(channel, shape.shards);
  const reply = sharded ? shardedReply(channel, node, shape.shards) : { ok: true, text: "OK" };
  const copies = reply.ok ? busCopies(shape, sharded) : 0;
  const reset = () => (setChannel("chat:{room7}"), setShape({ shards: 3, replicas: 1 }), setMode("PUBLISH"), setRate(1000), setFrom(0));
  return (
    <LabFrame id="messaging" title="How far does one message travel?" onReset={reset}>
      <div className="row end">
        <Field label="Channel" size="w-m" value={channel} maxLength={60} onChange={(e) => setChannel(e.target.value)} />
        <Seg label="Command" value={mode} options={[["PUBLISH", "PUBLISH"], ["SPUBLISH", "SPUBLISH"]]} onChange={setMode} />
        <Pick label="Sent to" size="w-m" value={`server-${node + 1}`} options={Array.from({ length: shape.shards }, (_, i) => `server-${i + 1}`)} onChange={(v) => setFrom(Number(v.slice(7)) - 1)} />
      </div>
      <div className="row">
        <Range label="Primaries" value={shape.shards} min={3} max={20} onChange={(shards) => setShape({ ...shape, shards })} />
        <Range label="Replicas for each" value={shape.replicas} min={0} max={3} onChange={(replicas) => setShape({ ...shape, replicas })} />
        <Range label="Messages in a second" value={rate} min={100} max={10000} step={100} onChange={setRate} />
      </div>
      <p style={{ margin: 0 }} aria-live="polite">
        The channel belongs to slot <strong>{keySlot(channel)}</strong> on <strong>server-{owner + 1}</strong>. Answer of server-{node + 1}:{" "}
        <span className={`mono verdict ${reply.ok ? "ok" : "no"}`}>{reply.ok ? "OK, this server takes it" : `-${reply.text}`}</span>
      </p>
      <Stats
        items={[
          ["Servers", shape.shards * (1 + shape.replicas)],
          ["Copies for each message", copies],
          ["Copies in a second", (copies * rate).toLocaleString("en-US"), !sharded && copies * rate > 50000 ? "bad" : undefined],
          ["Where a listener connects", sharded ? `server-${owner + 1}` : "any server"],
        ]}
      />
      <div className="grid-keys" role="img" aria-label={`${plural(copies, "other server")} ${copies === 1 ? "gets" : "get"} the message`}>
        {Array.from({ length: shape.shards }, (_, sh) =>
          Array.from({ length: shape.replicas + 1 }, (_, r) => {
            const source = sh === node && r === 0;
            const gets = reply.ok && !source && (!sharded || sh === owner);
            return (
              <div key={`${sh}-${r}`} className="kcard" style={{ cursor: "default", ...(source ? { background: "var(--server-soft)", color: "var(--on-fill)" } : gets ? { background: "var(--network-soft)", color: "var(--on-fill)" } : {}) }}>
                <b>
                  server-{sh + 1}
                  {r ? ` replica ${r}` : ""}
                </b>
                {source ? "you send it here" : gets ? "gets a copy" : "hears nothing"}
              </div>
            );
          }),
        )}
      </div>
    </LabFrame>
  );
}
