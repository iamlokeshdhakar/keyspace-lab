"use client";
import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from "react";
import { labById } from "@/data/labs";
import { Title } from "./brand";
import { markLab } from "@/lib/progress";

export const LabContext = createContext<{ variant?: string; alone: boolean; run: number; restart?: () => void }>({ alone: false, run: 0 });

export function LabFrame({ id, title, onReset, children }: { id: string; title?: string; onReset?: () => void; children: ReactNode }) {
  const meta = labById(id);
  const { variant, alone, run, restart } = useContext(LabContext);
  const reset = useRef<HTMLButtonElement>(null);
  // Reset draws the lab again from the start, so the focus has to be given back to the button.
  useEffect(() => {
    if (run) reset.current?.focus({ preventScroll: true });
  }, [run]);
  const start = typeof meta?.start === "object" ? meta.start[variant || (meta.variants?.[0][0] ?? "")] : meta?.start;
  return (
    <div role="group" className="lab" aria-label={`${title ?? meta?.title} lab`} onClickCapture={(e) => !reset.current?.contains(e.target as Node) && markLab(id)} onChangeCapture={() => markLab(id)}>
      <div className="lab-head">
        <h3>
          <Title text={title ?? meta?.title ?? id} />
        </h3>
        <span className="tag">{meta?.mode}</span>
        {onReset && (
          <button ref={reset} type="button" className="btn quiet" onClick={() => (onReset(), restart?.())}>
            Reset
          </button>
        )}
      </div>
      {(meta?.goal || (alone && start)) && (
        <div className="lab-lead">
          {meta?.goal && <p>{meta.goal}</p>}
          {alone && start && (
            <p>
              <strong>Start here:</strong> {start}
            </p>
          )}
        </div>
      )}
      <div className="lab-body">{children}</div>
      <p className="lab-foot" style={{ margin: 0 }}>
        <strong>What is simplified here:</strong> {meta?.limits}
      </p>
    </div>
  );
}

export function Btn({ kind = "", ...p }: { kind?: "" | "primary" | "danger" | "quiet" } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...p} className={`btn ${kind} ${p.className ?? ""}`} />;
}

export function Range({ label, value, min, max, step = 1, unit = "", onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <label className="range" htmlFor={id}>
      <span>
        {label}
        <output>
          {value}
          {unit}
        </output>
      </span>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

/** A choice between a few options. `named` also shows the label above the options, for options such as 4, 8 and 16. */
export function Seg<T extends string>({ label, value, options, onChange, named = false }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; named?: boolean }) {
  const group = (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
  if (!named) return group;
  return (
    <div className="seg-named">
      <span className="cap" aria-hidden="true">{label}</span>
      {group}
    </div>
  );
}

export function Tabs<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Area({ label, ...p }: { label: string } & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <label className="field grow">
      {label}
      <textarea autoComplete="off" autoCapitalize="off" spellCheck={false} {...p} />
    </label>
  );
}

export function Field({ label, size = "grow", ...p }: { label: string; size?: "w-s" | "w-m" | "grow" } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "size">) {
  return (
    <label className={`field ${size}`}>
      {label}
      <input autoComplete="off" spellCheck={false} {...p} />
    </label>
  );
}

export function Pick({ label, value, options, onChange, size = "w-m" }: { label: string; value: string; options: readonly string[]; onChange: (v: string) => void; size?: "w-s" | "w-m" | "grow" }) {
  return (
    <label className={`field ${size}`}>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  );
}

export function Stats({ items }: { items: [string, ReactNode, ("good" | "bad")?][] }) {
  return (
    <div className="stats">
      {items.map(([label, v, tone]) => (
        <div key={label} className={`stat ${tone ?? ""}`}>
          <b>{v}</b>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

export function Notes({ items, empty }: { items: string[]; empty: string }) {
  return (
    <div className="panel" aria-live="polite">
      <h4>What changed inside</h4>
      {items.length ? (
        <ul className="notes">
          {items.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>
          {empty}
        </p>
      )}
    </div>
  );
}

export function Log({ entries, unit }: { entries: { at?: number; text: string; kind: "info" | "good" | "bad" }[]; unit?: (t: number) => string }) {
  return (
    <div className="panel">
      <h4>What happened, newest first</h4>
      <ol className="log" reversed>
        {entries
          .map((e, i) => (
            <li key={i}>
              {e.at !== undefined && unit && <span className="at">{unit(e.at)}</span>}
              <span className={e.kind}>{e.text}</span>
            </li>
          ))
          .reverse()}
      </ol>
    </div>
  );
}
