import Link from "next/link";
import type { ReactNode, RefObject } from "react";
import { FACTS, VIEWS, linksOf, partOf, sourcesOf } from "@/data/architecture/index.ts";
import { LAYERS, type Flow, type Part, type View } from "@/data/architecture/types.ts";
import { LABS } from "@/data/labs";
import { Fact, KindBadge, LessonLink, SETTING, SourceLink, places } from "./Fact";
import { Tag } from "./Glyph";

interface Head {
  heading: RefObject<HTMLHeadingElement | null>;
  close: () => void;
}
const Top = ({ tag, name, heading, close, what }: Head & { tag: ReactNode; name: string; what: string }) => (
  <header className="arch-panel-top">
    {tag}
    <button type="button" className="arch-x" onClick={close}>
      <span aria-hidden>×</span>
      <span className="sr">Close {what}</span>
    </button>
    <h2 tabIndex={-1} ref={heading}>
      {name}
    </h2>
  </header>
);
const Line = ({ dashed = false }: { dashed?: boolean }) => (
  <svg width="46" height="10" aria-hidden>
    <path d="M2 5h36" stroke="currentColor" strokeWidth="1.6" strokeDasharray={dashed ? "4 3" : undefined} />
    <path d="M46 5l-9-4.5v9z" fill="currentColor" />
  </svg>
);

/** What the reader sees before anything is chosen. */
export function Intro({ view }: { view: View }) {
  const layers = [...new Set(view.boxes.map((b) => partOf(b.part).layer))];
  return (
    <div className="arch-panel-in">
      <p className="meta-label">{view.name}</p>
      <h2>{view.asks}</h2>
      <p>{view.line}</p>
      <p>
        <b>Press a component</b> to read what it does and to see what it is connected to. Or choose a question above and follow it step by step.
      </p>
      <h3>Colours and signs</h3>
      <ul className="arch-key">
        {layers.map((l) => (
          <li key={l}>
            <Tag layer={l} />
            <span className="small">{LAYERS[l].means}</span>
          </li>
        ))}
      </ul>
      <h3>Arrows</h3>
      <ul className="arch-key">
        <li>
          <Line />
          <span className="small">The documentation or the source code shows this connection.</span>
        </li>
        <li>
          <Line dashed />
          <span className="small">A simplified connection.</span>
        </li>
      </ul>
    </div>
  );
}

export function Settings({ part }: { part: Part }) {
  if (!part.settings) return <p>It has no setting of its own.</p>;
  return (
    <dl className="arch-set">
      {part.settings.map(([name, does]) => (
        <div key={name}>
          <dt>
            <code>{name}</code>
          </dt>
          <dd>
            {does} <b>Default: {SETTING[name]!.v}.</b>{" "}
            <a href={SETTING[name]!.u} target="_blank" rel="noreferrer">
              {name.startsWith("sentinel ") ? "sentinel.conf" : "redis.conf"}
              <span aria-hidden> ↗</span>
              <span className="sr"> (opens in a new tab)</span>
            </a>
          </dd>
        </div>
      ))}
    </dl>
  );
}
export function More({ part }: { part: Part }) {
  return (
    <ul className="arch-more">
      {part.lessons.map((l) => (
        <li key={l}>
          <span className="meta-label">Lesson</span>
          <LessonLink id={l} />
        </li>
      ))}
      {part.labs?.map((l) => (
        <li key={l}>
          <span className="meta-label">Lab</span>
          <Link href={`/labs/${l}`}>{LABS.find((x) => x.id === l)!.title}</Link>
        </li>
      ))}
    </ul>
  );
}

/** Everything about one component. */
export function PartPanel({ part, view, open, show, ...head }: Head & { part: Part; view: View; open: (part: string) => void; show: (view: string) => void }) {
  const other = VIEWS.filter((v) => v.id !== view.id && v.boxes.some((b) => b.part === part.id));
  const section = (k: (typeof FACTS)[number][0]) => (
    <section>
      <h3>{FACTS.find((x) => x[0] === k)![1]}</h3>
      {part[k].map((x) => (
        <Fact key={x.text} fact={x} />
      ))}
    </section>
  );
  const to = (id: string) => (
    <button type="button" onClick={() => open(id)}>
      {partOf(id).name}
    </button>
  );
  return (
    <div className="arch-panel-in">
      <Top {...head} tag={<Tag layer={part.layer} />} name={part.name} what="this component" />
      <p className="arch-line">{part.line}</p>
      {section("what")}
      {section("why")}
      {section("how")}
      {section("inside")}
      <section>
        <h3>What it is connected to</h3>
        <ul className="arch-links">
          {linksOf(part.id).map(({ link, other: o, out }) => (
            <li key={`${link.from}>${link.to}`}>
              <p>
                {out ? part.name : to(o)} {link.says} {out ? to(o) : part.name}.
              </p>
              <p className="arch-src">
                <KindBadge kind={link.kind} />
                {places(link.src).map((x) => (
                  <SourceLink key={x} src={x} />
                ))}
              </p>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3>Settings</h3>
        <Settings part={part} />
      </section>
      {section("mind")}
      <section>
        <h3>Learn more here</h3>
        <More part={part} />
      </section>
      <section>
        <h3>All its sources</h3>
        <ul className="arch-refs">
          {places(sourcesOf(part)).map((x) => (
            <li key={x}>
              <SourceLink src={x} />
            </li>
          ))}
        </ul>
      </section>
      {other.length > 0 && (
        <section>
          <h3>See it in another view</h3>
          <div className="arch-pills">
            {other.map((v) => (
              <button key={v.id} type="button" onClick={() => show(v.id)}>
                {v.name}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

/** One question, step by step. */
export function FlowPanel({ flow, step, go, playing, play, ...head }: Head & { flow: Flow; step: number; go: (step: number) => void; playing: boolean; play: (on: boolean) => void }) {
  const at = flow.steps[step]!, last = step === flow.steps.length - 1;
  return (
    <div className="arch-panel-in">
      <Top {...head} tag={<span className="meta-label">Step by step</span>} name={flow.question} what="this question" />
      <ol className="arch-steps" aria-label="Steps">
        {flow.steps.map((s, i) => (
          <li key={s.title}>
            <button type="button" aria-current={i === step ? "step" : undefined} onClick={() => go(i)}>
              {i + 1}
              <span className="sr">: {s.title}</span>
            </button>
          </li>
        ))}
      </ol>
      <div aria-live="polite" className="arch-step">
        <p className="meta-label">
          Step {step + 1} of {flow.steps.length}
        </p>
        <h3 className="arch-step-name">{at.title}</h3>
        {at.facts.map((x) => (
          <Fact key={x.text} fact={x} />
        ))}
      </div>
      <div className="row arch-play">
        <button type="button" className="btn" disabled={!step} onClick={() => go(step - 1)}>
          Back
        </button>
        <button type="button" className="btn primary" onClick={() => go(last ? 0 : step + 1)}>
          {last ? "Start again" : "Next step"}
        </button>
        <button type="button" className="btn" aria-pressed={playing} onClick={() => play(!playing)}>
          {playing ? "Pause" : "Play"}
        </button>
      </div>
    </div>
  );
}
