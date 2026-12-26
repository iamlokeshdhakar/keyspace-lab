"use client";
/** What the pages of all practice projects share: steps, choices, a small terminal, pictures of time, and the check at the end. */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { LabelRow, PageHead, Title } from "@/components/brand";
import { Inline } from "@/components/Markdown";
import { CommandText } from "@/components/Terminal";
import { Btn, Seg } from "@/components/ui";
import { PROJECTS } from "@/data/projects";
import { MiniRedis } from "@/engine/redis";
import { formatReply, type Reply } from "@/engine/reply";

const Steps = createContext(0);
const WORDS = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

export function Project({ id, steps, children }: { id: string; steps: number; children: ReactNode }) {
  const at = PROJECTS.findIndex((p) => p.id === id);
  const p = PROJECTS[at];
  return (
    <div className="wrap page project">
      <PageHead label={`Project ${at + 1} / ${p.title}`} right={`${WORDS[steps]} steps`} title={p.heading[0]} light={p.heading[1]}>
        {p.intro}
      </PageHead>
      <Steps.Provider value={steps}>{children}</Steps.Provider>
    </div>
  );
}
export function Before({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="stage" aria-label={title}>
      <LabelRow left="Before you start" />
      <h2>
        <Title text={title} />
      </h2>
      {children}
    </section>
  );
}
export function Stage({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  const of = useContext(Steps);
  return (
    <section className="stage" aria-label={`Step ${n}: ${title}`}>
      <LabelRow left={`Step ${n} of ${of}`} />
      <h2>
        <Title text={title} />
      </h2>
      {children}
    </section>
  );
}
export function P({ text, muted = false, live = false }: { text: string; muted?: boolean; live?: boolean }) {
  return (
    <p className={muted ? "small muted" : undefined} aria-live={live ? "polite" : undefined}>
      <Inline text={text} />
    </p>
  );
}
/** What to press in a step, and what to look at. */
export const Task = ({ text }: { text: string }) => <P text={`**Do this:** ${text}`} />;
export function List({ items, ordered = false }: { items: string[]; ordered?: boolean }) {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag>
      {items.map((x) => (
        <li key={x}>
          <Inline text={x} />
        </li>
      ))}
    </Tag>
  );
}

/** A decision: the options, and what the chosen one means. */
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T | ""; options: readonly (readonly [T, string, string])[]; onChange: (v: T) => void }) {
  const text = options.find((o) => o[0] === value)?.[2];
  return (
    <div className="choice">
      <Seg label={label} value={value as T} options={options.map(([v, name]) => [v, name] as const)} onChange={onChange} />
      <p aria-live="polite">{text ? <Inline text={text} /> : <span className="muted">Nothing is chosen yet.</span>}</p>
    </div>
  );
}

/** A question to think about before the page gives the answer. */
export function Guess({ q, options, why }: { q: string; options: [string, boolean][]; why: string }) {
  const [at, setAt] = useState<number | null>(null);
  return (
    <div className="choice">
      <P text={`**Think first:** ${q}`} />
      <div className="row">
        {options.map(([name], i) => (
          <Btn key={name} aria-pressed={at === i} onClick={() => setAt(i)}>
            {name}
          </Btn>
        ))}
      </div>
      <div aria-live="polite">
        {at !== null && (
          <p className={`verdict ${options[at][1] ? "ok" : "no"}`}>
            {options[at][1] ? "Right. " : "Not quite. "}
            <Inline text={why} />
          </p>
        )}
      </div>
    </div>
  );
}

/* A small Redis that runs the commands of a button. */
interface Line {
  text: string;
  kind: "in" | "out" | "err" | "dim";
}
const START = Date.UTC(2027, 0, 4, 9);
export interface Cli {
  redis: MiniRedis;
  lines: Line[];
  /** Milliseconds since the start, on the clock of this small Redis. */
  now: number;
  run: (...cmds: string[]) => Reply[];
  /** Shows a command that this small Redis doesn't have, with the answer that a real one gives. */
  show: (cmd: string, answer: string) => void;
  say: (text: string) => void;
  skip: (ms: number, text: string) => void;
  reset: () => void;
}
function boot(setup: readonly string[], config?: Record<string, string>) {
  const clock = { t: START };
  const redis = new MiniRedis({ config, now: () => clock.t });
  for (const l of setup) redis.exec(l);
  return { clock, redis };
}
export function useCli(setup: readonly string[] = [], config?: Record<string, string>): Cli {
  const [s, setS] = useState(() => ({ ...boot(setup, config), lines: [] as Line[] }));
  const add = (...l: Line[]) => setS((x) => ({ ...x, lines: [...x.lines, ...l].slice(-60) }));
  const forward = (ms: number) => {
    const { clock } = s;
    move(clock, ms);
  };
  return {
    redis: s.redis,
    lines: s.lines,
    now: s.clock.t - START,
    run: (...cmds) => {
      const replies = cmds.map((c) => {
        forward(5);
        return s.redis.exec(c).reply;
      });
      add(...cmds.flatMap((c, i): Line[] => [{ text: c, kind: "in" }, { text: formatReply(replies[i]), kind: replies[i].t === "error" ? "err" : "out" }]));
      return replies;
    },
    show: (cmd, answer) => add({ text: cmd, kind: "in" }, { text: answer, kind: "out" }),
    say: (text) => add({ text, kind: "dim" }),
    skip: (ms, text) => {
      forward(ms);
      add({ text, kind: "dim" });
    },
    reset: () => setS({ ...boot(setup, config), lines: [] }),
  };
}
function move(c: { t: number }, ms: number) {
  c.t += ms;
}
/** What Redis was asked and what it answered, newest at the end. */
export function Screen({ cli, empty = "Press a button. The commands and the answers of Redis appear here." }: { cli: Cli; empty?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [cli.lines]);
  return (
    <div className="term p-screen">
      <div className="term-out" ref={box} role="log" aria-label="Commands and answers" tabIndex={0}>
        {!cli.lines.length && <div className="dim">{empty}</div>}
        {cli.lines.map((l, i) =>
          l.kind === "in" ? (
            <div key={i}>
              <span className="dim">redis&gt; </span>
              <CommandText line={l.text} />
            </div>
          ) : (
            <div key={i} className={l.kind}>
              {l.text}
            </div>
          ),
        )}
      </div>
    </div>
  );
}
/** The answer of a command as plain text, without quotes and numbers in front. */
export const word = (r: Reply): string => (r.t === "nil" || r.t === "nilarray" ? "" : r.t === "array" || r.t === "set" ? r.v.map(word).join(" ") : r.t === "map" ? r.v.flat().map(word).join(" ") : String(r.v));

export type Tone = "good" | "bad" | "wait" | "calm";
export interface Row {
  name: string;
  bars?: { from: number; to: number; tone: Tone; text?: string }[];
  marks?: { at: number; tone: Tone }[];
}
/** Time from left to right. Every row is one server, person or key. The text for screen readers says what the picture shows. */
export function Timeline({ rows, end, unit, label, legend = [], lines = [] }: { rows: Row[]; end: number; unit: string; label: string; legend?: [tone: Tone, text: string, mark?: "mark"][]; lines?: number[] }) {
  const pos = (x: number) => `${Math.min(100, Math.max(0, (x / end) * 100))}%`;
  return (
    <figure className="p-time">
      <div role="img" aria-label={label}>
        {rows.map((r) => (
          <div key={r.name} className="p-row">
            <span>{r.name}</span>
            <div>
              {lines.map((x) => (
                <em key={x} style={{ left: pos(x) }} />
              ))}
              {r.bars?.map((b, i) => (
                <i key={`b${i}`} className={b.tone} style={{ left: pos(b.from), width: `calc(${pos(b.to)} - ${pos(b.from)})` }}>
                  {b.text}
                </i>
              ))}
              {r.marks?.map((m, i) => (
                <b key={`m${i}`} className={m.tone} style={{ left: pos(m.at) }} />
              ))}
            </div>
          </div>
        ))}
        <div className="p-row scale">
          <span />
          <div>
            <small>0</small>
            <small>
              {end.toLocaleString("en-US")} {unit}
            </small>
          </div>
        </div>
      </div>
      {legend.length > 0 && (
        <figcaption>
          {legend.map(([tone, text, mark]) => (
            <span key={text}>
              {mark ? <b className={tone} /> : <i className={tone} />} {text}
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}
/** Amounts beside each other. A red bar is one that is too much. */
export function Amounts({ items, label, full = 1 }: { items: { name: string; n: number; text: string; bad?: boolean }[]; label: string; /** The amount that fills the whole bar, if it is more than the largest one. */ full?: number }) {
  const max = Math.max(full, ...items.map((x) => x.n));
  return (
    <div className="bars amounts" role="group" aria-label={label}>
      {items.map((x) => (
        <div key={x.name} className="bar">
          <span>{x.name}</span>
          <span className="t">
            <i style={{ width: `${(x.n / max) * 100}%`, background: x.bad ? "var(--fail)" : undefined }} />
          </span>
          <span className="v">{x.text}</span>
        </div>
      ))}
    </div>
  );
}
export function Table({ label, head, rows, pick }: { label: string; head: string[]; rows: ReactNode[][]; pick?: number }) {
  return (
    <div className="scroll" tabIndex={0} role="group" aria-label={`Table: ${label}`}>
      <table>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={i === pick ? "picked" : undefined}>
              {r.map((c, j) => (
                <td key={j}>{typeof c === "string" ? <Inline text={c} /> : c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export type Verdict = [name: string, ok: boolean, why: string];
export function Check({ verdicts, done, next }: { verdicts: Verdict[]; done: string; next: string[] }) {
  return (
    <>
      <p>A ✓ is good. A ✕ means that something is still missing, and the text says which step to go back to.</p>
      <ul className="goals">
        {verdicts.map(([name, ok, why]) => (
          <li key={name}>
            <span className={`g ${ok ? "ok" : ""}`} aria-hidden>
              {ok ? "✓" : "✕"}
            </span>
            <span>
              <strong>{name}.</strong>
              <span className="sr">{ok ? " Good." : " Still missing."}</span> <Inline text={why} />
            </span>
          </li>
        ))}
      </ul>
      <p aria-live="polite">{verdicts.every((v) => v[1]) ? done : "Your design isn't ready yet. Go back to the steps with a ✕."}</p>
      <p>Before real users depend on it, these things help too:</p>
      <List items={next} />
    </>
  );
}

/** The memory of these keys, worked out by the small Redis from the sizes in the source code. */
export function cost(...cmds: string[]): number {
  const { redis } = boot(cmds);
  return [...redis.db.values()].reduce((n, k) => n + redis.keyMemory(k), 0);
}
/** Bytes in units of 1,000, so that the reader can check them in their head. */
export const big = (n: number) => (n >= 1e12 ? `${(n / 1e12).toFixed(1)} TB` : n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} KB` : `${Math.round(n)} B`);
export const num = (n: number) => (Math.round(n) || 0).toLocaleString("en-US");
export { plural } from "@/lib/words";
export const MEMORY = "These numbers are calculated from the sizes in the Redis source code. A real server needs a little more, for example for the tables in which it finds the keys.";
