"use client";
import { useReducer } from "react";
import { Btn, LabFrame, Log, Stats } from "@/components/ui";
import { CLIENTS, newTurn, PHASES, turn } from "@/sims/turn";

const TAG = { quiet: "", sent: "hot", "in this turn": "hot", "answer is ready": "hot", "got its answer": "ok" } as const;

export function TurnLab() {
  const [s, act] = useReducer(turn, null, newTurn);
  return (
    <LabFrame id="turn" onReset={() => act({ type: "reset" })}>
      <div className="row" role="group" aria-label="What happens outside">
        {CLIENTS.map((c) => (
          <Btn key={c} disabled={!["quiet", "got its answer"].includes(s.clients[c])} onClick={() => act({ type: "send", client: c })}>
            Client {c} sends a command
          </Btn>
        ))}
        <Btn disabled={s.due} onClick={() => act({ type: "time" })}>
          100 ms pass
        </Btn>
      </div>
      <div className="flow" role="group" aria-label="One turn of the loop">
        {PHASES.map((p, i) => (
          <span key={p} style={{ display: "contents" }}>
            {i > 0 && <span aria-hidden>→</span>}
            <span className={`step ${i === s.phase ? "on" : ""}`} aria-current={i === s.phase ? "step" : undefined}>
              {p}
            </span>
          </span>
        ))}
      </div>
      <div className="row">
        <Btn kind="primary" onClick={() => act({ type: "next" })}>
          {["Look for work", "Serve the clients", "Look at the regular jobs", "Send the answers"][s.phase]}
        </Btn>
      </div>
      <p style={{ margin: 0 }} aria-live="polite">
        <strong>{s.log.at(-1)?.text ?? "Redis sleeps. It waits for a message, or for the moment when a regular job is due."}</strong>
      </p>
      <div className="chips">
        {CLIENTS.map((c) => (
          <span key={c} className={`tag ${TAG[s.clients[c]]}`}>
            Client {c}: {s.clients[c]}
          </span>
        ))}
      </div>
      <Stats
        items={[
          ["Turns of the loop", s.turns],
          ["Regular job", s.due ? "due now" : `in ${s.left} ms`],
          ["Times the job ran", s.jobs],
        ]}
      />
      <Log entries={s.log} />
    </LabFrame>
  );
}
