"use client";
import { grouped } from "@/lib/words";
import { useReducer, useState } from "react";
import { Btn, LabFrame, Log, Seg, Stats } from "@/components/ui";
import { idText, initStreams, lagOf, NEVER, pendingOf, streamsReducer, type Group, type StreamAction, type StreamState } from "@/sims/streams";

export type Mode = "groups" | "keep" | "recovery";
const begin = (mode: Mode) => (mode === "recovery" ? initStreams([["billing", ["ana", "ben"]]], 3) : initStreams([["billing", ["ana", "ben"]], ["search", ["indexer"]]], 4));
const sec = (t: number) => `${((t - 1000) / 1000).toFixed(0)} s`;
const times = (n: number) => (n === NEVER ? "too often" : n === 1 ? "once" : `${n} times`);

function Worker({ s, g, name, mode, go }: { s: StreamState; g: Group; name: string; mode: Mode; go: (a: StreamAction) => void }) {
  const recovery = mode === "recovery";
  const up = !!g.consumers.find((c) => c.name === name)?.up;
  const held = pendingOf(g, name);
  const at = { group: g.name, consumer: name };
  const act = (text: string, a: StreamAction, off = !up) => (
    <Btn onClick={() => go(a)} disabled={off} aria-label={`${name}: ${text}`}>
      {text}
    </Btn>
  );
  return (
    <div className={`node ${up ? "" : "down"}`}>
      <header>
        <b>{name}</b>
        <span className={`tag ${up ? "ok" : "bad"}`}>{up ? `group ${g.name}` : "crashed"}</span>
      </header>
      <p className="small" style={{ margin: "0 0 8px" }}>
        Works on:{" "}
        {held.length ? grouped(held.map((p) => `${idText(p.id)}, given out ${times(p.count)}, ${(s.now - p.at) / 1000} s ago`).join("; ")) : "nothing"}
      </p>
      <div className="row">
        {act("Read one", { type: "read", ...at })}
        {act("Work and XACK", { type: "work", ...at, outcome: "ack" }, !up || !held.length)}
        {recovery ? act("Work, crash before XACK", { type: "work", ...at, outcome: "crash-before-ack" }, !up || !held.length) : mode === "keep" && act("XACKDEL ACKED", { type: "ackdel", ...at, mode: "ACKED" }, !up || !held.length)}
        {act(up ? "Crash" : "Start again", { type: "toggle", ...at }, false)}
        {recovery && (
          <>
            {act("XAUTOCLAIM after 60 s", { type: "autoclaim", ...at, minIdle: 60_000 })}
            {act("Read with CLAIM 60 s", { type: "read", ...at, claim: 60_000 })}
            {act("XNACK FAIL", { type: "nack", ...at, mode: "FAIL" }, !up || !held.length)}
            {act("Give up after 3 tries", { type: "bury", ...at, after: 3 }, !up || !held.length)}
          </>
        )}
      </div>
    </div>
  );
}

const TITLE: Record<Mode, string> = { groups: "Two groups, one stream", keep: "Make the stream shorter", recovery: "Crash, take over, pay twice" };

export function StreamBench({ mode }: { mode: Mode }) {
  const recovery = mode === "recovery";
  const [s, go] = useReducer(streamsReducer, mode, begin);
  const [idmp, setIdmp] = useState<"plain" | "idmp">("plain");
  const g = s.groups[0];
  const twice = Object.entries(s.charges).filter(([, n]) => n > 1);
  return (
    <LabFrame id="messaging" title={TITLE[mode]} onReset={() => (go({ type: "reset", to: begin(mode) }), setIdmp("plain"))}>
      <div className="row">
        <Btn kind="primary" onClick={() => go({ type: "add" })}>
          XADD an order
        </Btn>
        {mode === "keep" && <Btn onClick={() => go({ type: "trim", keep: 2 })}>XTRIM MAXLEN 2</Btn>}
        {recovery && (
          <>
            <Btn onClick={() => go({ type: "add", poison: true })}>XADD a broken order</Btn>
            <Btn onClick={() => go({ type: "resend", idmp: idmp === "idmp" })}>Send the last order again</Btn>
            <Btn onClick={() => go({ type: "tick", ms: 60_000 })}>Wait a minute</Btn>
          </>
        )}
      </div>
      {recovery && (
        <div className="row">
          <Seg label="The sender repeats with" value={idmp} options={[["plain", "XADD"], ["idmp", "XADD with IDMP"]]} onChange={setIdmp} />
          <label className="check">
            <input type="checkbox" checked={s.remember} onChange={(e) => go({ type: "remember", on: e.target.checked })} /> Workers write down which orders are paid
          </label>
        </div>
      )}
      <div className="panel">
        <h4>The stream, oldest first</h4>
        <div className="chips">
          {s.entries.map((e) => {
            const p = g.pel.find((x) => x.id === e.id);
            const state = p ? (p.consumer ? `pending, ${p.consumer}` : "given back") : e.id > g.lastId ? "new" : "done";
            return (
              <span key={e.id} className={`chip ${state === "new" ? "" : state === "done" ? "ok" : p?.consumer ? "mem" : "server"}`}>
                {idText(e.id)} {e.order}
                {e.poison ? " (broken)" : ""}: {state}
              </span>
            );
          })}
          {!s.entries.length && <span className="muted small">empty</span>}
        </div>
      </div>
      <Stats
        items={[
          ...s.groups.flatMap((x): [string, string | number][] => [
            [`${x.name}: read up to`, x.lastId ? idText(x.lastId) : "0-0"],
            [`${x.name}: pending`, x.pel.length],
            [`${x.name}: lag`, lagOf(s, x) ?? "unknown"],
          ]),
          ...(recovery ? ([["Paid more than once", twice.length, twice.length ? "bad" : undefined], ["Broken orders put aside", s.dead.length]] as [string, number, ("good" | "bad")?][]) : []),
        ]}
      />
      <div className={recovery ? "cols2" : "cols3"}>
        {s.groups.flatMap((x) => x.consumers.map((c) => <Worker key={c.name} s={s} g={x} name={c.name} mode={mode} go={go} />))}
      </div>
      {recovery && (
        <p style={{ margin: 0 }} className={twice.length ? "verdict no" : ""} aria-live="polite">
          {twice.length ? `Paid more than once: ${twice.map(([o, n]) => `${o} (${n} times)`).join(", ")}.` : "So far, nobody has paid twice."}
        </p>
      )}
      <Log entries={s.log} unit={sec} />
    </LabFrame>
  );
}
