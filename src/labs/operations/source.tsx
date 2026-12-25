"use client";
import { useEffect, useRef, useState } from "react";
import { Btn, LabFrame } from "@/components/ui";
import { WALKTHROUGHS } from "@/data/walkthroughs";
import { calm, freeView } from "@/lib/view";

/** A short piece of the C source: one step at a time, with the values that change. */
export function SourceLab({ variant = "" }: { variant?: string }) {
  const w = WALKTHROUGHS[variant] ?? Object.values(WALKTHROUGHS)[0];
  const [at, setAt] = useState(0);
  const step = w.steps[at];
  const lit = (i: number) => i + 1 >= step.from && i + 1 <= step.to;
  const box = useRef<HTMLDivElement>(null);
  const note = useRef<HTMLDivElement>(null);
  const shown = useRef(at);
  // The code scrolls in its own box, so the bright lines stay in view.
  useEffect(() => {
    const el = box.current;
    const first = el?.querySelector<HTMLElement>(".on");
    if (el && first) el.scrollTop = Math.max(0, first.offsetTop - el.clientHeight / 5);
    // The page moves only as far as the code and its explanation need, and not when the lab has just been opened.
    if (!el || !note.current || shown.current === at) return;
    shown.current = at;
    const rects = [el, note.current].map((x) => x.getBoundingClientRect());
    const [top, bottom] = [Math.min(...rects.map((r) => r.top)), Math.max(...rects.map((r) => r.bottom))];
    const free = freeView();
    const by = top < free.top ? top - free.top - 10 : Math.min(bottom - free.bottom + 10, top - free.top - 10);
    if (top < free.top || bottom > free.bottom) scrollBy({ top: by, behavior: calm() ? "auto" : "smooth" });
  }, [at]);
  // What each value was before this step, to show what has changed.
  const before: Record<string, string> = Object.assign({}, ...w.steps.slice(0, at).map((s) => s.vars));
  const vars = Object.entries(step.vars);
  const range = step.from === step.to ? `line ${w.line + step.from - 1}` : `lines ${w.line + step.from - 1} to ${w.line + step.to - 1}`;
  return (
    <LabFrame id="source" title={w.title} onReset={() => setAt(0)}>
      <p style={{ margin: 0 }}>
        <strong>What happens here:</strong> {w.intro}
      </p>
      <div className="row">
        <Btn onClick={() => setAt(at - 1)} disabled={at === 0}>
          Back
        </Btn>
        <Btn kind="primary" onClick={() => setAt(at + 1)} disabled={at === w.steps.length - 1}>
          Next step
        </Btn>
      </div>
      <div ref={note} className="side src-note" data-follows aria-live="polite">
        <h4>
          Step {at + 1} of {w.steps.length}, {range}
        </h4>
        <p>{step.note}</p>
        {vars.length > 0 && (
          <dl className="vars" aria-label="Values after this step">
            {vars.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>
                  {v}
                  {before[k] !== undefined && before[k] !== v && <span className="muted"> was {before[k]}</span>}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <div ref={box} className="src" data-follows tabIndex={0} role="group" aria-label={`${w.symbol} in ${w.file}, from line ${w.line}`}>
        {w.lines.map((l, i) => (
          <div key={i} className={lit(i) ? "on" : undefined}>
            <span className="no" aria-hidden>
              {w.line + i}
            </span>
            <code>{l || " "}</code>
          </div>
        ))}
      </div>
      <div className="flow" role="group" aria-label="Steps">
        {w.steps.map((_, i) => (
          <button key={i} type="button" className={i < at ? "past" : ""} aria-current={i === at ? "step" : undefined} aria-label={`Step ${i + 1}`} onClick={() => setAt(i)}>
            {i + 1}
          </button>
        ))}
        <a className="small mono" href={`https://github.com/redis/redis/blob/8.12.2/src/${w.file}#L${w.line}`} target="_blank" rel="noreferrer">
          {w.file}, line {w.line}
        </a>
      </div>
    </LabFrame>
  );
}
