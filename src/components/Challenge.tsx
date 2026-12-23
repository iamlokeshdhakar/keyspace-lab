"use client";
import { useEffect, useId, useRef, useState } from "react";
import { challengeById, type AnswerChallenge, type Challenge, type ChoiceChallenge, type OrderChallenge, type TerminalChallenge } from "@/data/challenges";
import { hash32 } from "@/engine/util";
import { passChallenge, useProgress } from "@/lib/progress";
import { useRedis } from "@/lib/useRedis";
import { Title } from "./brand";
import { Inline } from "./Markdown";
import { Terminal } from "./Terminal";
import { Btn } from "./ui";

export function ChallengeCard({ id, titled = true }: { id: string; titled?: boolean }) {
  const c = challengeById(id);
  const passed = !!useProgress().challenges[id];
  const [hint, setHint] = useState(false);
  const hintId = useId();
  if (!c) return null;
  return (
    <section className="chal" aria-label={`Challenge: ${c.title}`}>
      {(titled || passed) && (
        <h3>
          {titled && <Title text={c.title} />} {passed && <span className="tag ok">solved</span>}
        </h3>
      )}
      <p>
        <strong>Your task:</strong> <Inline text={c.prompt} />
      </p>
      <Body c={c} />
      <div style={{ marginTop: 12 }}>
        <Btn kind="quiet" aria-expanded={hint} aria-controls={hintId} onClick={() => setHint(!hint)}>
          {hint ? "Hide the hint" : "Show a hint"}
        </Btn>
        <div id={hintId} aria-live="polite">
          {hint && (
            <p className="small muted" style={{ margin: "8px 0 0" }}>
              <Inline text={c.hint} />
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
function Body({ c }: { c: Challenge }) {
  if (c.type === "terminal") return <InTerminal c={c} />;
  if (c.type === "answer") return <Answer c={c} />;
  if (c.type === "choice") return <Choice c={c} />;
  return <Order c={c} />;
}

function InTerminal({ c }: { c: TerminalChallenge }) {
  const h = useRedis(c.setup);
  const [n, setN] = useState(0);
  const [help, setHelp] = useState(false);
  const helpId = useId();
  // Some goals are true from the start. Showing them as reached before the first command would confuse.
  const started = h.history.length > 0;
  const met = c.goals.map((g) => started && g.ok(h.redis, h.history));
  const all = met.every(Boolean);
  return (
    <>
      <Terminal
        key={n}
        handle={h}
        short
        intro={c.setup.length ? "This is a simulated Redis. The data for this task is already in it." : "This is a simulated Redis. It is empty."}
      />
      <p style={{ margin: "18px 0 -8px" }}>
        <strong>What you need to reach</strong>
      </p>
      <ul className="goals" aria-label="What you need to reach">
        {c.goals.map((g, i) => (
          <li key={g.label}>
            <span className={`g ${met[i] ? "ok" : ""}`} aria-hidden>
              {met[i] ? "✓" : ""}
            </span>
            <span>
              <Inline text={g.label} />
              <span className="sr">{met[i] ? " (reached)" : " (not reached yet)"}</span>
            </span>
          </li>
        ))}
      </ul>
      <div aria-live="polite">{all && <Passed id={c.id} text="Well done. You have reached everything on the list." />}</div>
      <div className="row">
        <Btn onClick={() => (h.reset(), setN(n + 1))}>Start over</Btn>
        <Btn kind="quiet" aria-expanded={help} aria-controls={helpId} onClick={() => setHelp(!help)}>
          {help ? "Hide the solution" : "Show a solution"}
        </Btn>
      </div>
      <div id={helpId} aria-live="polite">
        {help && (
          <>
            <p className="small muted" style={{ margin: "10px 0 0" }}>
              Type {c.solution.length === 1 ? "this command" : "these commands one after another"}. Other solutions can be right too.
            </p>
            <ol className="mono small" style={{ marginTop: 6 }}>
              {c.solution.map((s, i) => (
                <li key={i}>{s.length > 160 ? `${s.slice(0, 160)}…` : s}</li>
              ))}
            </ol>
          </>
        )}
      </div>
    </>
  );
}
/** Appearing on the page records the challenge as solved. */
function Passed({ id, text }: { id: string; text: string }) {
  useEffect(() => passChallenge(id), [id]);
  return <p className="verdict ok">{text}</p>;
}

function Answer({ c }: { c: AnswerChallenge }) {
  const [v, setV] = useState("");
  const [state, setState] = useState<"" | "no" | "ok" | "shown">("");
  /** What is wrong with the way the answer is written. */
  const [say, setSay] = useState("");
  const verdict = useRef<HTMLDivElement>(null);
  const check = () => {
    const ok = v.trim() ? c.ok(v, c.unit) : "Type your answer in the box first.";
    setSay(typeof ok === "string" ? ok : "");
    setState(typeof ok === "string" ? "" : ok ? "ok" : "no");
    if (ok === true) passChallenge(c.id);
  };
  return (
    <>
      <form className="answer" onSubmit={(e) => (e.preventDefault(), check())}>
        <input aria-label="Your answer" value={v} onChange={(e) => (setV(e.target.value), setState(""), setSay(""))} />
        {c.unit && <span className="muted">{c.unit}</span>}
        <Btn kind="primary" type="submit">
          Check
        </Btn>
        {state === "no" && (
          <Btn
            kind="quiet"
            onClick={() => {
              // This button disappears, so the focus goes to the text that it opens.
              setState("shown");
              verdict.current?.focus();
            }}
          >
            Show the answer
          </Btn>
        )}
      </form>
      <div ref={verdict} tabIndex={-1} aria-live="polite">
        {say && <p className="verdict">{say}</p>}
        {state === "no" && <p className="verdict no">Not yet. Try again, or press &quot;Show a hint&quot;.</p>}
        {(state === "ok" || state === "shown") && (
          <p className={`verdict ${state === "ok" ? "ok" : ""}`}>
            {state === "ok" ? "Correct. " : `The answer is ${c.solution}. `}
            <Inline text={c.explain} />
          </p>
        )}
      </div>
    </>
  );
}

function Choice({ c }: { c: ChoiceChallenge }) {
  const [pick, setPick] = useState<Record<number, string>>({});
  const [checked, setChecked] = useState(false);
  const right = c.items.filter((x, i) => pick[i] === x.answer).length;
  const left = c.items.length - Object.keys(pick).length;
  return (
    <>
      <div style={{ display: "grid", gap: 14 }}>
        {c.items.map((x, i) => (
          <div key={x.text}>
            <p style={{ margin: "0 0 6px" }}>
              <Inline text={x.text} />
            </p>
            <div className="seg" role="group" aria-label={x.text}>
              {x.options.map((o) => (
                <button key={o} type="button" aria-pressed={pick[i] === o} onClick={() => (setPick({ ...pick, [i]: o }), setChecked(false))}>
                  {o}
                </button>
              ))}
            </div>
            {checked && (
              <p className={`verdict small ${pick[i] === x.answer ? "ok" : "no"}`} style={{ marginTop: 6 }}>
                {pick[i] === x.answer ? <Inline text={`Right. ${x.why}`} /> : "This one is not right yet."}
              </p>
            )}
          </div>
        ))}
      </div>
      <div className="row" style={{ marginTop: 14 }}>
        <Btn
          kind="primary"
          disabled={left > 0}
          onClick={() => {
            setChecked(true);
            if (right === c.items.length) passChallenge(c.id);
          }}
        >
          Check
        </Btn>
        <span aria-live="polite">{checked ? `${right} of ${c.items.length} right.` : ""}</span>
        {left > 0 && <span className="small muted">First choose an answer for each line. {left === 1 ? "1 line is" : `${left} lines are`} left.</span>}
      </div>
    </>
  );
}

/** Shuffled the same way every time, and never already in order. */
export function shuffled(id: string, steps: string[]): string[] {
  const out = steps.slice().sort((a, b) => hash32(id + a) - hash32(id + b));
  return out.every((s, i) => s === steps[i]) ? [...out.slice(1), out[0]] : out;
}
function Order({ c }: { c: OrderChallenge }) {
  const [list, setList] = useState(() => shuffled(c.id, c.steps));
  const [state, setState] = useState<"" | "ok" | "no">("");
  const [moved, setMoved] = useState("");
  const move = (i: number, d: number) => {
    if (!(i + d in list)) return;
    const next = list.slice();
    setMoved(`Now number ${i + d + 1}: ${list[i]}`);
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setList(next);
    setState("");
  };
  const placed = list.filter((s, i) => s === c.steps[i]).length;
  return (
    <>
      <p className="small muted">Move the steps with the arrows until the first one is at the top.</p>
      <ol className="order">
        {list.map((s, i) => (
          <li key={s}>
            <span>
              {i + 1}. {s}
            </span>
            <button type="button" onClick={() => move(i, -1)} aria-disabled={i === 0} aria-label={`Move up: ${s}`}>
              ↑
            </button>
            <button type="button" onClick={() => move(i, 1)} aria-disabled={i === list.length - 1} aria-label={`Move down: ${s}`}>
              ↓
            </button>
          </li>
        ))}
      </ol>
      <div className="sr" aria-live="polite">
        {moved}
      </div>
      <Btn
        kind="primary"
        onClick={() => {
          const ok = placed === list.length;
          setState(ok ? "ok" : "no");
          if (ok) passChallenge(c.id);
        }}
      >
        Check the order
      </Btn>
      <div aria-live="polite">
        {state === "no" && (
          <p className="verdict no">
            {placed} of {list.length} are in the right place.
          </p>
        )}
        {state === "ok" && (
          <p className="verdict ok">
            Correct. <Inline text={c.explain} />
          </p>
        )}
      </div>
    </>
  );
}
