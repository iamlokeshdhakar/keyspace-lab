"use client";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { lessonContext, levelOf } from "@/data/curriculum";
import { termById } from "@/data/glossary";
import { labById } from "@/data/labs";
import { moduleLook } from "@/data/look";
import { hash32 } from "@/engine/util";
import { goToStep, stepInAddress, watchAddress } from "@/lib/address";
import { finishLesson, reopenLesson, saveQuiz, saveStep, useProgress, visitLesson } from "@/lib/progress";
import { setReading, useReading } from "@/lib/reading";
import { questionsOf, toSteps, type Step } from "@/lib/steps";
import type { Block, Lesson, QuizQuestion } from "@/lib/types";
import { BlockView } from "./Blocks";
import { Inline, TermWord } from "./Markdown";
import { Art, Rings } from "./Art";
import { LabelRow, Title, two } from "./brand";
import { Logo, Menu, ThemeSwitch } from "./Shell";
import { Btn } from "./ui";

const KIND: Record<string, string> = {
  problem: "The problem",
  concept: "The idea",
  example: "Example",
  visual: "See it",
  internals: "Inside Redis",
  experiment: "Try it",
  application: "In a real system",
  performance: "What it costs",
  challenge: "Your turn",
};
const TAG: Record<Step["kind"], string> = { start: "Start", read: "Read", lab: "Try it", check: "Question", challenge: "Your turn", finish: "Finish" };

interface Play {
  lesson: Lesson;
  steps: Step[];
  at: number;
  all: boolean;
  go: (i: number) => void;
  readAs: (page: boolean) => void;
  questions: QuizQuestion[];
  picks: Record<number, string>;
  pick: (q: number, text: string) => void;
  again: () => void;
  openSources: () => void;
}
const PlayContext = createContext<Play | null>(null);
const usePlay = () => useContext(PlayContext)!;
const correct = (q: QuizQuestion) => q.options.find((o) => o.ok)?.text;

/** A panel at the side. The browser keeps the focus inside, closes it with Escape and gives the focus back. */
function Sheet({ ref, title, children }: { ref: RefObject<HTMLDialogElement | null>; title: string; children: ReactNode }) {
  const close = () => ref.current?.close();
  return (
    <dialog className="sheet" ref={ref} aria-label={title} onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="sheet-in">
        <div className="sheet-head">
          <h2>
            <Title text={title} />
          </h2>
          <button type="button" className="round" aria-label={`Close: ${title}`} onClick={close}>
            <span aria-hidden>×</span>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/**
 * A lesson, one step at a time. All steps are in the page from the start, so it can be read, searched and printed without
 * this script. The reader can switch to everything on one page.
 */
export function LessonScreen({ lesson, baseline }: { lesson: Lesson; baseline: string }) {
  const steps = useMemo(() => toSteps(lesson), [lesson]);
  const questions = useMemo(() => questionsOf(lesson), [lesson]);
  const all = useReading() === "page";
  const name = useSyncExternalStore(watchAddress, () => stepInAddress(lesson.id), () => "");
  const at = Math.max(0, steps.findIndex((s) => s.id === name));
  const [picks, setPicks] = useState<Record<number, string>>({});
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDialogElement>(null);
  const sources = useRef<HTMLDialogElement>(null);
  const shown = useRef<string | null>(null);

  useEffect(() => visitLesson(lesson.id), [lesson.id]);
  const go = useCallback(
    (i: number) => {
      list.current?.close?.();
      const to = Math.max(0, Math.min(steps.length - 1, i));
      goToStep(lesson.id, to ? steps[to]!.id : "");
    },
    [lesson.id, steps],
  );
  // A new step starts at its top, with the focus on its heading, so that a screen reader reads it.
  useEffect(() => {
    if (at) saveStep(lesson.id, steps[at]!.id);
    const view = `${at} ${all}`;
    const before = shown.current;
    shown.current = view;
    if (before === null || before === view) return;
    const step = root.current?.querySelector<HTMLElement>(`[data-step="${at}"]`);
    if (all && at) step?.scrollIntoView();
    else window.scrollTo({ top: 0, behavior: "instant" });
    step?.querySelector<HTMLElement>("[data-head]")?.focus({ preventScroll: true });
  }, [at, all, lesson.id, steps]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (all || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      if (document.querySelector("dialog[open], .menu-card.open")) return;
      if ((e.target as Element).closest?.("input, select, textarea, button:not(.opt), a, pre, svg, summary, .scroll, .lab, .chal")) return;
      go(at + (e.key === "ArrowRight" ? 1 : -1));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [at, all, go]);
  const readAs = useCallback(
    (page: boolean) => {
      list.current?.close?.();
      if (!page && root.current) {
        // Go on with the step that the reader has scrolled to.
        const tops = [...root.current.querySelectorAll<HTMLElement>("[data-step]")].map((e) => e.getBoundingClientRect().top);
        const here = tops.findLastIndex((t) => t < 160);
        if (here > 0 && tops.some((t) => t !== 0)) goToStep(lesson.id, steps[here]!.id, true);
      }
      setReading(page ? "page" : "steps");
    },
    [lesson.id, steps],
  );
  const play = useMemo<Play>(
    () => ({
      lesson,
      steps,
      at,
      all,
      go,
      readAs,
      questions,
      picks,
      pick: (q, text) => {
        if (q in picks) return;
        const next = { ...picks, [q]: text };
        setPicks(next);
        // Saved when all are answered, and at once when one is wrong, so that "Read these again" doesn't have to wait.
        const right = questions.filter((x, i) => correct(x) === next[i]).length;
        const answered = Object.keys(next).length;
        if (answered === questions.length || right < answered) saveQuiz(lesson.id, right, answered);
      },
      again: () => {
        setPicks({});
        go(steps.findIndex((s) => s.kind === "check"));
      },
      openSources: () => sources.current?.showModal(),
    }),
    [lesson, steps, at, all, go, readAs, questions, picks],
  );
  const ctx = lessonContext(lesson.id);
  if (!ctx) return null;
  /** Each kind of step has its own ground, so that a reader sees at once what comes. */
  const tone = (s: Step) => (s.kind === "start" ? `hue hue-${moduleLook(ctx.module.n).hue}` : s.kind === "finish" ? "dark" : s.kind === "read" && lesson.sections[s.section ?? 0]!.kind === "problem" ? "stone" : "");
  const now = steps[at]!;
  const last = at === steps.length - 1;
  return (
    <PlayContext.Provider value={play}>
      <div className={`player ${all ? "all" : ""}`} ref={root}>
        <header className="lesson-bar">
          <Logo />
          <Link className="bar-back" href={`/modules/${ctx.module.slug}`}>
            <span aria-hidden>←</span> <span className="bar-name">Module {ctx.module.n}</span>
          </Link>
          <div className="segs" role="progressbar" aria-label="Place in this lesson" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={at + 1} aria-valuetext={`Step ${at + 1} of ${steps.length}`}>
            {steps.map((s, i) => (
              <span key={s.id} className={`${i < at ? "past" : i === at ? "now" : ""} ${s.kind === "lab" ? "tall" : ""}`} />
            ))}
          </div>
          <button type="button" className="bar-btn framed" onClick={() => readAs(!all)}>
            {all ? "Step by step" : "One page"}
          </button>
          <button type="button" className="bar-btn" aria-haspopup="dialog" onClick={play.openSources}>
            Sources <span className="count">{lesson.refs.length}</span>
          </button>
          <ThemeSwitch />
          <Menu />
        </header>
        <p className="sr" aria-live="polite">
          {all ? "Everything on one page" : `Step ${at + 1} of ${steps.length}`}
        </p>

        {steps.map((s, i) => (
          <section key={s.id} id={s.id} data-step={i} className={`lstep is-${s.kind} ${tone(s)} ${i === at ? "on" : ""}`}>
            <StepView step={s} n={i} baseline={baseline} />
          </section>
        ))}

        <nav className="dock" aria-label="Steps">
          {all ? (
            <Btn onClick={() => readAs(false)}>Back to one step at a time</Btn>
          ) : (
            <>
              <button type="button" className="round" disabled={at === 0} aria-label="Back one step" onClick={() => go(at - 1)}>
                <span aria-hidden>←</span>
              </button>
              <button type="button" className="dock-mid" aria-haspopup="dialog" onClick={() => list.current?.showModal()}>
                <span className="meta-label">
                  Step {at + 1} of {steps.length}
                </span>
                <span className="dock-name">{now.title}</span>
              </button>
              {last ? (
                <Link className="btn primary" href={ctx.next ? `/learn/${ctx.next.id}` : "/learn"} onClick={() => finishLesson(lesson.id)}>
                  {ctx.next ? "Next lesson" : "Finish"} <span aria-hidden>→</span>
                </Link>
              ) : (
                <Btn kind="primary" onClick={() => go(at + 1)}>
                  {at === 0 ? "Begin" : "Next"} <span aria-hidden>→</span>
                </Btn>
              )}
            </>
          )}
        </nav>

        <Sheet ref={list} title="All steps">
          <ol className="step-list">
            {steps.map((s, i) => (
              <li key={s.id}>
                <button type="button" aria-current={i === at ? "step" : undefined} onClick={() => go(i)}>
                  <span className="n">{two(i + 1)}</span>
                  <span>
                    {s.kind === "start" ? "Start" : s.title}
                    {s.parts > 1 && (
                      <small>
                        Part {s.part} of {s.parts}
                      </small>
                    )}
                  </span>
                  <span className="tag">{TAG[s.kind]}</span>
                </button>
              </li>
            ))}
          </ol>
          <Btn onClick={() => readAs(!all)}>{all ? "Show one step at a time" : "Show everything on one page"}</Btn>
        </Sheet>
        <Sheet ref={sources} title="Where these facts come from">
          <Sources lesson={lesson} baseline={baseline} />
        </Sheet>
      </div>
    </PlayContext.Provider>
  );
}

function Sources({ lesson, baseline }: { lesson: Lesson; baseline: string }) {
  return (
    <>
      <p>This lesson is about Redis {baseline}. It is based on these pages of the official docs and these places in the source code.</p>
      {lesson.versions && (
        <p>
          <Inline text={lesson.versions} />
        </p>
      )}
      {(["doc", "src"] as const).map((kind) => {
        const refs = lesson.refs.filter((r) => r.kind === kind);
        return (
          refs.length > 0 && (
            <section key={kind}>
              <h3>
                <Title text={kind === "doc" ? "Official Redis docs" : `Redis source code, version ${baseline}`} />
              </h3>
              <ul className="refs">
                {refs.map((r) => (
                  <li key={r.url}>
                    <a href={r.url} target="_blank" rel="noreferrer" className={r.kind === "src" ? "mono small" : undefined}>
                      {r.kind === "src" ? `${r.file.replace("src/", "")}: ${r.symbol}` : r.note} <span aria-hidden>↗</span>
                    </a>
                    <span className="muted">{r.kind === "src" ? r.note : r.url.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "")}</span>
                  </li>
                ))}
              </ul>
            </section>
          )
        );
      })}
      <p className="muted small">This is an independent learning project. Redis Ltd. did not make it and does not support it.</p>
    </>
  );
}

function StepView({ step, n, baseline }: { step: Step; n: number; baseline: string }) {
  switch (step.kind) {
    case "start":
      return <Start baseline={baseline} />;
    case "check":
      return <Check step={step} />;
    case "finish":
      return <Finish step={step} />;
    case "lab":
    case "challenge":
      return <Hands step={step} n={n} />;
    default:
      return <Read step={step} />;
  }
}

function Head({ step }: { step: Step }) {
  const { lesson } = usePlay();
  const ctx = lessonContext(lesson.id)!;
  const kind = lesson.sections[step.section ?? 0]!.kind;
  const extra = kind === "internals" ? (levelOf(ctx.module).audience === "Beginner" ? "Extra detail. You can skip it" : "More detail") : undefined;
  return (
    <>
      <LabelRow left={KIND[kind] ?? TAG[step.kind]} right={[extra, step.parts > 1 && `Part ${step.part} of ${step.parts}`].filter(Boolean).join(", ")} />
      <h2 className={`step-title ${step.part > 1 ? "again" : ""}`} tabIndex={-1} data-head>
        <Title text={step.title} />
      </h2>
    </>
  );
}
const Text = ({ blocks }: { blocks: Block[] }) => blocks.map((b, i) => <BlockView key={i} b={b} />);

/** Wide tables and long examples need the whole width. Smaller ones stand beside the text. */
function isWide(b?: Block): boolean {
  if (b?.t === "table") return b.head.length > 3 || b.rows.flat().join("").length > 620;
  return b?.t === "code" && b.text.split("\n").some((l) => l.length > 62);
}
function Read({ step }: { step: Step }) {
  const text = step.before.length + step.after.length > 0;
  return (
    <div className={`reading ${!step.show ? "" : isWide(step.show) || !text ? "wide" : "beside"}`}>
      <Head step={step} />
      <div className="beat prose">
        {step.before.length > 0 && (
          <div className="say">
            <Text blocks={step.before} />
          </div>
        )}
        {step.show && (
          <div className="show">
            <BlockView b={step.show} />
          </div>
        )}
        {step.after.length > 0 && (
          <div className="say more">
            <Text blocks={step.after} />
          </div>
        )}
      </div>
    </div>
  );
}

/** A lab or a challenge. It is loaded when its step opens, and stays as the reader left it. */
function Hands({ step, n }: { step: Step; n: number }) {
  const { at, all } = usePlay();
  const [seen, setSeen] = useState(false);
  if (!seen && (all || at === n)) setSeen(true);
  const lab = step.show?.t === "lab" ? step.show : undefined;
  return (
    <div className="hands">
      <div className={`hands-top ${lab ? "dark" : ""}`}>
        <Head step={step} />
        {step.before.length > 0 && (
          <div className="prose lead">
            <Text blocks={step.before} />
          </div>
        )}
        {step.tasks.length > 0 && <Tasks items={step.tasks} />}
      </div>
      {!lab || seen ? (
        <BlockView b={step.show!} under={step.title} />
      ) : (
        <p>
          <Link className="btn" href={`/labs/${lab.id}`}>
            Open the lab: {labById(lab.id)?.title}
          </Link>
        </p>
      )}
      {step.after.length > 0 && (
        <div className={`prose hands-after ${lab ? "dark" : ""}`}>
          <Text blocks={step.after} />
        </div>
      )}
    </div>
  );
}
/** What to do in a lab, one thing at a time, so that the lab stays in view. */
function Tasks({ items }: { items: string[] }) {
  const [i, setI] = useState(0);
  return (
    <div className="tasks">
      <ol>
        {items.map((t, k) => (
          <li key={k} className={k === i ? "on" : ""}>
            <Inline text={t} />
          </li>
        ))}
      </ol>
      {items.length > 1 && (
        <div className="tasks-nav">
          <button type="button" className="round" disabled={i === 0} aria-label="Task before" onClick={() => setI(i - 1)}>
            <span aria-hidden>←</span>
          </button>
          <span aria-live="polite">
            Task {i + 1} of {items.length}
          </span>
          <button type="button" className="round" disabled={i === items.length - 1} aria-label="Next task" onClick={() => setI(i + 1)}>
            <span aria-hidden>→</span>
          </button>
        </div>
      )}
    </div>
  );
}

function Start({ baseline }: { baseline: string }) {
  const { lesson, steps, all, readAs, go, openSources } = usePlay();
  const p = useProgress();
  const ctx = lessonContext(lesson.id)!;
  const done = !!p.done[lesson.id];
  const inModule = ctx.module.lessons.filter((l) => l.id);
  const lab = steps.findIndex((s) => s.kind === "lab");
  const stopped = done ? 0 : Math.max(0, steps.findIndex((s) => s.id === p.steps[lesson.id]));
  return (
    <div className="start">
      <Rings />
      <LabelRow left={`${two(ctx.module.n)} / ${ctx.module.title}`} right={`Lesson ${inModule.findIndex((l) => l.id === lesson.id) + 1} of ${inModule.length}, ${levelOf(ctx.module).audience}`} />
      <div className="read-as" role="group" aria-label="How do you want to read this lesson?">
        <button type="button" className="btn" aria-pressed={!all} onClick={() => readAs(false)}>
          Step by step
        </button>
        <button type="button" className="btn" aria-pressed={all} onClick={() => readAs(true)}>
          Everything on one page
        </button>
      </div>
      <div className="start-main">
        <div>
          <h1 tabIndex={-1} data-head>
            <Title text={lesson.title} accent />
          </h1>
          <p className="lead">
            <Inline text={lesson.summary} />
          </p>
        </div>
        <Art name={moduleLook(ctx.module.n).art} />
      </div>
      <div className="facts-line">
        <span>
          {steps.length} steps, about {lesson.minutes} minutes
        </span>
        <span>
          Redis {baseline}.{" "}
          <button type="button" className="textlink" onClick={openSources}>
            See the sources
          </button>
        </span>
        {done && <span className="tag ok">finished</span>}
      </div>
      {(stopped > 0 || lab > 0) && (
        <div className="row">
          {stopped > 0 && <Btn onClick={() => go(stopped)}>Continue at step {stopped + 1}</Btn>}
          {lab > 0 && <Btn onClick={() => go(lab)}>Try the lab first</Btn>}
        </div>
      )}
      <div className="start-foot">
        <div>
          <h2 className="label">After this lesson you can</h2>
          <ul>
            {lesson.objectives.map((o) => (
              <li key={o}>
                <Inline text={o} />
              </li>
            ))}
          </ul>
        </div>
        {lesson.concepts.length > 0 && (
          <div>
            <h2 className="label">Words you will meet. Press one to see what it means</h2>
            <ul className="meet">
              {lesson.concepts.map((c) => (
                <li key={c}>
                  <TermWord id={c}>{termById(c)?.term}</TermWord>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

/** Options are shuffled by their text, so the right one isn't always in the same place. */
const mixed = (q: QuizQuestion) => q.options.slice().sort((a, b) => hash32(q.q + a.text) - hash32(q.q + b.text));
function Check({ step }: { step: Step }) {
  const { questions, picks, pick } = usePlay();
  return (
    <div className="asking">
      <LabelRow left="Check yourself" />
      <h2 className="step-title again" tabIndex={-1} data-head>
        <Title text={step.title} />
      </h2>
      <div className="quiz">
        {step.questions.map((n) => {
          const q = questions[n]!;
          const mine = picks[n];
          const done = mine !== undefined;
          return (
            <fieldset key={n}>
              <legend>
                <Inline text={q.q} />
              </legend>
              {mixed(q).map((o) => {
                const cls = !done ? "" : o.ok ? "right" : mine === o.text ? "wrong" : "";
                return (
                  <button key={o.text} type="button" className={`opt ${cls}`} aria-disabled={done} onClick={() => pick(n, o.text)}>
                    <span className="mark" aria-hidden>
                      {cls === "right" ? "✓" : cls === "wrong" ? "✕" : "○"}
                    </span>
                    <span>
                      <Inline text={o.text} />
                      {cls && <span className="sr">{cls === "right" ? " (correct)" : " (your answer, wrong)"}</span>}
                    </span>
                  </button>
                );
              })}
              <div aria-live="polite">
                {done && (
                  <p className="why">
                    <strong>{correct(q) === mine ? "Right." : "Not right."}</strong> <Inline text={q.why} />
                  </p>
                )}
              </div>
            </fieldset>
          );
        })}
      </div>
    </div>
  );
}

function Finish({ step }: { step: Step }) {
  const { lesson, steps, questions, picks, again, go } = usePlay();
  const progress = useProgress();
  const done = !!progress.done[lesson.id];
  const ctx = lessonContext(lesson.id)!;
  const right = questions.filter((q, i) => correct(q) === picks[i]).length;
  /** The result of an earlier visit, as long as nothing is answered in this one. */
  const before = Object.keys(picks).length ? undefined : progress.quiz[lesson.id];
  const open = before?.total === questions.length ? -1 : questions.findIndex((_, i) => !(i in picks));
  return (
    <div className="ending">
      <LabelRow left="The end of this lesson" />
      <h2 className="step-title" tabIndex={-1} data-head>
        <Title text={step.title} />
      </h2>
      <div className="ending-cols">
        <div className="prose">
          <Text blocks={step.before} />
          <div className="row">
            {ctx.next && (
              <Link className="btn" href={`/learn/${ctx.next.id}`} onClick={() => finishLesson(lesson.id)}>
                Next: {ctx.next.title}
              </Link>
            )}
            {ctx.prev && (
              <Link className="btn quiet" href={`/learn/${ctx.prev.id}`}>
                Lesson before: {ctx.prev.title}
              </Link>
            )}
          </div>
        </div>
        <div>
          <h3 className="label">Your answers</h3>
          <p className="score">
            {before ? `${before.right} of ${before.total} right, last time` : `${right} of ${questions.length} right${open >= 0 ? " so far" : ""}`}.
          </p>
          <div className="row">
            {open >= 0 ? <Btn onClick={() => go(steps.findIndex((s) => s.questions.includes(open)))}>Go to the open question</Btn> : <Btn onClick={again}>Answer again</Btn>}
            {done ? <Btn onClick={() => reopenLesson(lesson.id)}>Mark as unfinished</Btn> : <Btn onClick={() => finishLesson(lesson.id)}>Mark as finished</Btn>}
          </div>
        </div>
      </div>
    </div>
  );
}
