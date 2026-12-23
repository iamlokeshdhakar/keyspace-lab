"use client";
import { useReducer, useState } from "react";
import { Btn, LabFrame, Log, Range, Seg, Stats } from "@/components/ui";
import { aofCommands, audit, guaranteeReducer, initGuarantee, initRace, nextCommand, PLANS, raceReducer, type Plan, type Problem, type RaceState, type Who } from "@/sims/transactions";

export function TransactionsLab({ variant = "" }: { variant?: string }) {
  return variant === "guarantees" ? <Guarantees /> : <Race />;
}

const STATE = { working: "not finished", paid: "has got the money", refused: "refused, not enough money" };

function ClientCard({ s, who, onStep, onFinish }: { s: RaceState; who: Who; onStep: () => void; onFinish: () => void }) {
  const c = s.clients[who];
  const next = nextCommand(s, who);
  return (
    <div className="node caller">
      <header>
        <b>Program {who}</b>
        <span className="small muted">wants {c.amount}</span>
      </header>
      <dl>
        <dt>has read</dt>
        <dd>{c.seen ?? "nothing yet"}</dd>
        {s.plan === "watch" && (
          <>
            <dt>WATCH</dt>
            <dd>{c.dirty ? "somebody changed it" : c.watching ? "is watching" : "off"}</dd>
          </>
        )}
        <dt>try</dt>
        <dd>{c.tries}</dd>
        <dt>result</dt>
        <dd>{STATE[c.result]}</dd>
      </dl>
      <div className="row">
        <Btn kind="primary" onClick={onStep} disabled={!next}>
          {next ? `${who} sends ${next.length > 34 ? "EVAL" : next}` : `${who} is done`}
        </Btn>
        <Btn onClick={onFinish} disabled={!next} aria-label={`Finish ${who}`}>
          Finish
        </Btn>
      </div>
    </div>
  );
}

function Race() {
  const [s, go] = useReducer(raceReducer, undefined, () => initRace());
  const { paid, missing, done } = audit(s);
  const finish = (who: Who) => Array.from({ length: 12 }, () => go({ type: "step", who }));
  return (
    <LabFrame id="transactions" title="Two programs, one balance" onReset={() => go({ type: "reset" })}>
      <Seg named label="How does each program take the money?" value={s.plan} options={Object.entries(PLANS).map(([k, p]) => [k as Plan, p.name] as const)} onChange={(plan) => go({ type: "setup", plan })} />
      <div className="row">
        <Range label="A wants" value={s.clients.A.amount} min={10} max={100} step={10} onChange={(a) => go({ type: "setup", a })} />
        <Range label="B wants" value={s.clients.B.amount} min={10} max={100} step={10} onChange={(b) => go({ type: "setup", b })} />
      </div>
      <p style={{ margin: 0 }}>There are 100 in the account. You decide who sends the next command.</p>
      <div className="cols2">
        {(["A", "B"] as const).map((who) => (
          <ClientCard key={who} s={s} who={who} onStep={() => go({ type: "step", who })} onFinish={() => finish(who)} />
        ))}
      </div>
      <div>
        <Btn onClick={() => Array.from({ length: 24 }, (_, i) => go({ type: "step", who: i % 2 ? "B" : "A" }))} disabled={done}>
          A and B in turns, to the end
        </Btn>
      </div>
      <Stats
        items={[
          ["Balance in Redis", s.balance, s.balance < 0 ? "bad" : undefined],
          ["Money given out", paid, paid > s.start ? "bad" : undefined],
          ["Given out + balance", paid + s.balance, missing ? "bad" : "good"],
          ["Tries of both", s.clients.A.tries + s.clients.B.tries],
        ]}
      />
      <p style={{ margin: 0 }} className={done ? `verdict ${missing ? "no" : "ok"}` : ""} aria-live="polite">
        {!done
          ? "What is given out and what is left must be 100 together."
          : missing
            ? `${Math.abs(missing)} too much. One program wrote a balance that it had calculated from an old value.`
            : "Correct. Every payment is in the balance."}
      </p>
      <div className="panel">
        <h4>What the server got, in this order</h4>
        <ol className="log">
          {s.log.map((l, i) => (
            <li key={i}>
              <span className="at">{l.who}</span>
              <span className="mono small">
                {l.cmd}: {l.reply}
              </span>
            </li>
          ))}
          {!s.log.length && <li className="muted small">Nothing yet.</li>}
        </ol>
      </div>
    </LabFrame>
  );
}

const PROBLEMS: [Problem, string][] = [
  ["none", "Nothing"],
  ["arity", "A command is incomplete"],
  ["type", "bob is a list"],
];

function Guarantees() {
  const [s, go] = useReducer(guaranteeReducer, undefined, initGuarantee);
  const [lost, setLost] = useState(20);
  const [problem, setProblem] = useState<Problem>("none");
  const total = Number(s.data.alice) + Number(s.data.bob);
  return (
    <LabFrame id="transactions" title="Mistakes and a crash" onReset={() => (go({ type: "reset" }), setLost(20), setProblem("none"))}>
      <Seg named label="What goes wrong?" value={problem} options={PROBLEMS} onChange={setProblem} />
      <div>
        <Btn kind="primary" onClick={() => go({ type: "run", problem })}>
          Move 30 from alice to bob
        </Btn>
      </div>
      {s.run && (
        <>
          <div className="wire" tabIndex={0} aria-label="The transaction and its replies">
            {s.run.lines.map((l) => (
              <div key={l.cmd}>
                &gt; {l.cmd}
                <div className={l.bad ? "bad" : ""} style={{ whiteSpace: "pre-wrap", color: l.bad ? "var(--fail)" : "var(--ink-2)" }}>
                  {l.reply}
                </div>
              </div>
            ))}
          </div>
          <Stats
            items={[
              ["Server", s.up ? "running" : "off", s.up ? undefined : "bad"],
              ["alice", s.up ? (s.data.alice ?? "missing") : "gone"],
              ["bob", s.up ? (s.data.bob ?? "missing") : "gone"],
              ["Together", !s.up || Number.isNaN(total) ? "unknown" : total, total === 200 ? "good" : undefined],
              ["later", s.data.later ?? "not set"],
            ]}
          />
          <div className="panel">
            <h4>The log on the disk, {s.file.length} bytes</h4>
            <div className="chips">
              {aofCommands(s.file).map((c) => (
                <span key={c.from} className={`chip ${c.whole ? (/^(MULTI|EXEC)$/.test(c.text) ? "server" : "") : "bad"}`}>
                  {c.text}
                </span>
              ))}
            </div>
          </div>
          <Range label="Bytes that don't reach the disk" value={lost} min={0} max={Math.min(100, s.file.length)} onChange={setLost} />
          <div className="row">
            <Btn kind="danger" onClick={() => go({ type: "crash", lost: Math.min(lost, s.file.length) })} disabled={!s.up}>
              Cut the power
            </Btn>
            <Btn onClick={() => go({ type: "restart" })} disabled={s.up}>
              Start again
            </Btn>
            <Btn onClick={() => go({ type: "write" })} disabled={!s.up}>
              SET later 1
            </Btn>
            <label className="check">
              <input type="checkbox" checked={s.allow} onChange={(e) => go({ type: "allow", on: e.target.checked })} /> Start with a damaged log, too (aof-load-truncated)
            </label>
          </div>
          <Log entries={s.log} />
        </>
      )}
    </LabFrame>
  );
}
