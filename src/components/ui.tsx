"use client";
import { Children, cloneElement, createContext, Fragment, isValidElement, useContext, useEffect, useId, useRef, type ReactNode } from "react";
import { labById } from "@/data/labs";
import { Title } from "./brand";
import { MoreBelow } from "./MoreBelow";
import { markLab } from "@/lib/progress";
import { grouped } from "@/lib/words";

export const LabContext = createContext<{ variant?: string; alone: boolean; run: number; restart?: () => void }>({ alone: false, run: 0 });

/** What starts a lab and only sets something: it goes to the side, and the picture gets the room. */
const isControl = (c: ReactNode) => {
  if (!isValidElement<{ className?: string }>(c)) return false;
  if (c.type === Range || c.type === Seg || c.type === Pick || c.type === Field || c.type === Btn || c.type === Tabs) return true;
  return typeof c.type === "string" && /(^| )(row|check|presets|seg|seg-named|side)( |$)/.test(c.props.className ?? "");
};
/** The parts of a lab, also those inside a fragment. */
const flat = (children: ReactNode, under = ""): ReactNode[] =>
  Children.toArray(children).flatMap((c) => {
    if (!isValidElement<{ children?: ReactNode }>(c)) return [c];
    const key = `${under}${c.key}`;
    return c.type === Fragment ? flat(c.props.children, key) : [under ? cloneElement(c, { key }) : c];
  });
/** How many parts at the start belong to the side: controls, and a sentence that leads to one. */
function sideParts(parts: ReactNode[]): number {
  let n = 0;
  while (n < parts.length && (isControl(parts[n]) || (isValidElement(parts[n]) && (parts[n] as { type: unknown }).type === "p" && isControl(parts[n + 1])))) n++;
  return n < parts.length ? n : 0;
}

/** The controls of a lab at the side, and the rest on the dark stage. */
export function LabParts({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const parts = flat(children);
  const cut = wide ? 0 : sideParts(parts);
  return (
    <div className={`lab-body ${cut ? "beside" : ""}`}>
      {cut > 0 && <div className="lab-side">{parts.slice(0, cut)}</div>}
      <div className="lab-stage dark">{parts.slice(cut)}</div>
    </div>
  );
}

/**
 * The frame of every lab: the controls at the side, the picture on a dark stage. A lab writes its parts one below the other,
 * and the controls that it begins with move to the side. In a narrow place they stand above the stage. `wide` keeps
 * everything on the stage. With `inside`, the lab brings its own LabParts.
 */
export function LabFrame({ id, title, onReset, wide = false, inside = false, children }: { id: string; title?: string; onReset?: () => void; wide?: boolean; inside?: boolean; children: ReactNode }) {
  const meta = labById(id);
  const { variant, alone, run, restart } = useContext(LabContext);
  const reset = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  // Reset draws the lab again from the start, so the focus has to be given back to the button.
  useEffect(() => {
    if (run) reset.current?.focus({ preventScroll: true });
  }, [run]);
  const start = typeof meta?.start === "object" ? meta.start[variant || (meta.variants?.[0][0] ?? "")] : meta?.start;
  const again = onReset && (
    <button ref={reset} type="button" className="btn quiet reset" onClick={() => (onReset(), restart?.())}>
      Reset <span aria-hidden>↺</span>
    </button>
  );
  return (
    <div ref={root} role="group" className={`lab ${alone ? "alone" : ""}`} aria-label={`${title ?? meta?.title} lab`} onClickCapture={(e) => !reset.current?.contains(e.target as Node) && markLab(id)} onChangeCapture={() => markLab(id)}>
      <div className="lab-head">
        {/* On its own page, the lab has its name at the top already. */}
        <h3 className={alone && (!title || title === meta?.title) ? "sr" : ""}>
          <Title text={title ?? meta?.title ?? id} />
        </h3>
        {!alone && <span className="tag">{meta?.modes?.[variant ?? ""] ?? meta?.mode}</span>}
        {again}
      </div>
      {(meta?.goal || (alone && start)) && (
        <div className="lab-lead">
          {meta?.goal && !alone && <p>{meta.goal}</p>}
          {alone && start && (
            <p>
              <strong>Start here:</strong> {start}
            </p>
          )}
        </div>
      )}
      {inside ? children : <LabParts wide={wide}>{children}</LabParts>}
      {!alone && (
        <p className="lab-foot">
          <strong>{meta?.variants ? "What is simplified in this lab and its other versions:" : "What is simplified here:"}</strong> {meta?.limits}
        </p>
      )}
      <MoreBelow lab={root} />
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
          {value.toLocaleString("en-US")}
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
          <b>{typeof v === "number" ? v.toLocaleString("en-US") : typeof v === "string" ? grouped(v) : v}</b>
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
              {e.at !== undefined && unit && <span className="at">{grouped(unit(e.at))}</span>}
              <span className={e.kind}>{grouped(e.text)}</span>
            </li>
          ))
          .reverse()}
      </ol>
    </div>
  );
}
