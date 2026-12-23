"use client";
import { useState } from "react";
import { LabFrame } from "@/components/ui";
import { CALM, COMMANDS, gate, type Situation } from "@/sims/gate";

const SWITCHES: [keyof Situation, string][] = [
  ["noLogin", "The client hasn't logged in"],
  ["readUser", "The user may only read"],
  ["full", "The memory is full"],
  ["replica", "The server is a replica"],
  ["loading", "The server is still loading"],
];
const MARK = { ok: "ok", stop: "bad", "not asked": "", "not reached": "" } as const;
const WORD = { ok: "passed", stop: "refused", "not asked": "not asked", "not reached": "not reached" } as const;

export function GateLab() {
  const [command, setCommand] = useState<string>(COMMANDS[0]);
  const [s, set] = useState(CALM);
  const v = gate(command, s);
  return (
    <LabFrame id="checks" onReset={() => (setCommand(COMMANDS[0]), set(CALM))}>
      <div className="presets" role="group" aria-label="The command">
        {COMMANDS.map((c) => (
          <button key={c} type="button" aria-pressed={c === command} onClick={() => setCommand(c)}>
            {c}
          </button>
        ))}
      </div>
      <fieldset className="switches">
        <legend>What is special right now?</legend>
        {SWITCHES.map(([k, label]) => (
          <label key={k} className="check">
            <input type="checkbox" checked={s[k]} onChange={(e) => set({ ...s, [k]: e.target.checked })} />
            {label}
          </label>
        ))}
      </fieldset>
      <p className={`verdict ${v.error ? "no" : "ok"}`} style={{ margin: 0 }} role="status">
        {v.error ? (
          <>
            Redis refuses {command}: <span className="mono">(error) {v.error.trim()}</span>
          </>
        ) : (
          `Redis runs ${command}. It has passed all checks.`
        )}
      </p>
      <ol className="gates">
        {v.checks.map((c) => (
          <li key={c.name} className={c.result === "not reached" ? "off" : ""}>
            <span className={`tag ${MARK[c.result]}`}>{WORD[c.result]}</span>
            <span>
              <strong>{c.name}.</strong> {c.question} <span className="muted">{c.why}</span>
            </span>
          </li>
        ))}
      </ol>
    </LabFrame>
  );
}
