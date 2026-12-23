"use client";
import { useReducer, useState } from "react";
import { Btn, LabFrame, Log, Seg, Stats } from "@/components/ui";
import { arrive, BIG, LIMIT, MESSAGES, newInbox, newOutbox, out, ROAD, type MessageId } from "@/sims/buffers";

const show = (s: string) => s.replace(/\r/g, "\\r").replace(/\n/g, "\\n");
const SIZES = [["10", "10 bytes at a time"], ["25", "25 bytes at a time"], ["1000", "All at once"]] as const;

function InLab() {
  const [size, setSize] = useState<(typeof SIZES)[number][0]>("10");
  const [s, set] = useState(() => newInbox("one"));
  const pick = (id: MessageId) => set(newInbox(id));
  const bytes = (n: number) => `${n} byte${n === 1 ? "" : "s"}`;
  return (
    <LabFrame id="buffers" onReset={() => (setSize("10"), pick("one"))}>
      <Seg label="What the client sends" value={s.id} onChange={pick} options={(Object.keys(MESSAGES) as MessageId[]).map((k) => [k, MESSAGES[k].name] as const)} />
      <Seg label="How the bytes arrive" value={size} onChange={setSize} options={SIZES} />
      <div className="row">
        <Btn kind="primary" disabled={!s.coming} onClick={() => set((x) => arrive(x, Number(size)))}>
          The next bytes arrive
        </Btn>
        <Btn onClick={() => pick(s.id)}>Send it again</Btn>
      </div>
      <div className="cols3">
        <div className="panel">
          <h4>On the way: {bytes(s.coming.length)}</h4>
          <div className="wire">{s.coming ? show(s.coming) : "nothing"}</div>
        </div>
        <div className="panel">
          <h4>In the query buffer: {bytes(s.buffer.length)}</h4>
          <div className="wire">{s.buffer ? show(s.buffer) : "empty"}</div>
        </div>
        <div className="panel">
          <h4>Parts of this command{s.parts ? `: ${s.argv.length} of ${s.parts}` : ""}</h4>
          <div className="chips">{s.argv.length ? s.argv.map((a, i) => <span key={i} className="chip server">{a}</span>) : <span className="muted small">none yet</span>}</div>
        </div>
      </div>
      <p style={{ margin: 0 }} aria-live="polite">
        <strong>{s.log.at(-1)?.text ?? "Nothing has arrived yet. Press the button to let the first bytes arrive."}</strong>
      </p>
      <Log entries={s.log} />
    </LabFrame>
  );
}

function OutLab() {
  const [s, act] = useReducer(out, null, newOutbox);
  const bar = (name: string, kb: number, max: number, color: string) => (
    <div className="bar">
      <span>{name}</span>
      <span className="t">
        <i style={{ width: `${Math.min(100, (kb / max) * 100)}%`, background: color }} />
      </span>
      <span className="v">{kb} KB</span>
    </div>
  );
  return (
    <LabFrame id="buffers" title="An answer for a slow client" onReset={() => act({ type: "reset" })}>
      <div className="row">
        <Btn kind="primary" disabled={s.closed} onClick={() => act({ type: "ask" })}>
          Ask for {BIG} KB (GET report)
        </Btn>
        <Btn disabled={s.closed || !s.road} onClick={() => act({ type: "read" })}>
          The client reads
        </Btn>
        <Btn onClick={() => act({ type: "other" })}>Another client sends PING</Btn>
      </div>
      <Seg label="Limit for the output buffer" value={s.limit ? "on" : "off"} onChange={(v) => act({ type: "limit", on: v === "on" })} options={[["off", "No limit (normal)"], ["on", `Limit of ${LIMIT} KB`]]} />
      <div className="bars">
        {bar("Waits in Redis", s.buffer, 1000, "var(--memory)")}
        {bar("On the way", s.road, ROAD, "var(--network)")}
      </div>
      <Stats
        items={[
          ["KB that wait in the output buffer", s.buffer, s.buffer >= LIMIT ? "bad" : undefined],
          ["KB that the client has read", s.read],
          ["Connection", s.closed ? "closed" : "open", s.closed ? "bad" : "good"],
        ]}
      />
      <p style={{ margin: 0 }} aria-live="polite">
        <strong>{s.log.at(-1)?.text ?? "The client is connected and has asked for nothing yet."}</strong>
      </p>
      <Log entries={s.log} />
    </LabFrame>
  );
}

export function BuffersLab({ variant }: { variant?: string }) {
  return variant === "out" ? <OutLab /> : <InLab />;
}
