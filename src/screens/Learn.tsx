"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PageHead, Title, two } from "@/components/brand";
import { isReady, LEVELS, READY_LESSONS, type Module } from "@/data/curriculum";
import { moduleLook } from "@/data/look";
import { clearProgress, useProgress } from "@/lib/progress";
import { matches } from "@/lib/search";

/** One lesson of the path, with the words that the search looks through. */
export interface PathEntry {
  id: string;
  module: number;
  title: string;
  summary: string;
  words: string;
  steps: number;
  lab: boolean;
}
const READY = LEVELS.flatMap((l) => l.modules).filter(isReady);
const WHO = ["All", "Beginner", "Intermediate", "Advanced"] as const;

/** "3 of 6 lessons done", with a line that fills. */
export function DoneCount({ ids, what = "lessons" }: { ids: string[]; what?: string }) {
  const p = useProgress();
  const n = ids.filter((id) => p.done[id]).length;
  return (
    <div className="done-count">
      <p className="small">
        <b>{n}</b> of {ids.length} {what} done. Kept in this browser only.
      </p>
      <div className="progress" role="progressbar" aria-label={`${what} done`} aria-valuemin={0} aria-valuemax={ids.length} aria-valuenow={n}>
        <i style={{ width: `${(n / ids.length) * 100}%` }} />
      </div>
    </div>
  );
}

export function LessonTags({ id, steps, lab }: { id: string; steps: number; lab: boolean }) {
  const done = !!useProgress().done[id];
  return (
    <span className="tags">
      {done && <span className="badge ok">✓ Done</span>}
      {lab && <span className="badge info">Hands-on</span>}
      <span className="badge">{steps} steps</span>
    </span>
  );
}

function Row({ e, label }: { e: PathEntry; label: string }) {
  return (
    <li>
      <Link className="lesson-row" href={`/learn/${e.id}`}>
        <span className="meta-label">{label}</span>
        <span className="lesson-name">
          <b>{e.title}</b>
          <span className="small muted">{e.summary}</span>
        </span>
        <LessonTags id={e.id} steps={e.steps} lab={e.lab} />
        <span className="arrow" aria-hidden>
          ↗
        </span>
      </Link>
    </li>
  );
}

function ModuleRow({ m, audience, index, open }: { m: Module; audience: string; index: PathEntry[]; open: boolean }) {
  const p = useProgress();
  const mine = index.filter((e) => e.module === m.n);
  const done = mine.filter((e) => p.done[e.id]).length;
  return (
    <li>
      <details open={open || undefined}>
        <summary>
          <span className="ghost" aria-hidden>
            {two(m.n)}
          </span>
          <span className="stop-name">
            <span className="stop-title">
              <span className="sr">Module {m.n}: </span>
              <Title text={m.title} light={moduleLook(m.n).turn} />
            </span>
            <span className="small muted">{m.summary}</span>
          </span>
          <span className="stop-meta">
            <span className="meta-label">{audience}</span>
            <span className="small muted">
              {done} of {mine.length} done
            </span>
          </span>
          <span className="plus" aria-hidden />
        </summary>
        <ol className="lesson-list">
          {mine.map((e, i) => (
            <Row key={e.id} e={e} label={two(i + 1)} />
          ))}
        </ol>
        <p className="stop-more">
          <Link className="arrow-link" href={`/modules/${m.slug}`}>
            Open module {m.n} with its labs <i aria-hidden>↗</i>
          </Link>
        </p>
      </details>
    </li>
  );
}

export function LearnScreen({ index }: { index: PathEntry[] }) {
  const p = useProgress();
  const [q, setQ] = useState("");
  const [who, setWho] = useState<(typeof WHO)[number]>("All");
  const [sure, setSure] = useState(false);
  const hits = useMemo(() => {
    if (!q.trim()) return [];
    const found = index.filter((e) => matches(q, e.title, e.summary, e.words));
    // A word in the title counts more than one in the text.
    return [...found.filter((e) => matches(q, e.title)), ...found.filter((e) => !matches(q, e.title))];
  }, [q, index]);
  const now = (p.last && index.find((e) => e.id === p.last)?.module) || READY[0]!.n;
  const planned = LEVELS.flatMap((l) => l.modules).filter((m) => !isReady(m));
  return (
    <>
      <div className="page-top wrap">
        <PageHead label="The path" right={`${READY.length} modules, ${READY_LESSONS.length} lessons`} title="One road" light="Take it step by step">
          Each module builds on the one before. New to Redis? Start with module 1. If you already use Redis at work, start with module 4. You only need to know a little programming.
        </PageHead>
      </div>
      <div className="wrap path-page">
        <div className="path-tools">
          <label className="field">
            Find a lesson
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="For example: quorum, skip list, TTL" />
          </label>
          <div className="seg-named">
            <span className="cap" aria-hidden="true">
              Where are you?
            </span>
            <div className="seg" role="group" aria-label="Where are you?">
              {WHO.map((w) => (
                <button key={w} type="button" aria-pressed={who === w} onClick={() => setWho(w)}>
                  {w}
                </button>
              ))}
            </div>
          </div>
          <DoneCount ids={READY_LESSONS.map((l) => l.id)} />
        </div>
        <p className="sr" aria-live="polite">
          {q.trim() ? `${hits.length} lessons found` : ""}
        </p>
        {q.trim() ? (
          <section>
            <h2 className="label">
              {hits.length} {hits.length === 1 ? "lesson" : "lessons"}
            </h2>
            {hits.length ? (
              <ul className="lesson-list">
                {hits.map((e) => (
                  <Row key={e.id} e={e} label={`M${e.module}`} />
                ))}
              </ul>
            ) : (
              <p>Nothing matches. Try a shorter word, or look on the page Look up a command.</p>
            )}
          </section>
        ) : (
          LEVELS.filter((l) => (who === "All" || l.audience === who) && l.modules.some(isReady)).map((l) => (
            <section key={l.n} className="path-level" aria-labelledby={`level-${l.n}`}>
              <div className="label-row">
                <h2 className="label" id={`level-${l.n}`}>
                  Level {l.n} / {l.title}
                </h2>
              </div>
              <ol className="path-stops">
                {l.modules.filter(isReady).map((m) => (
                  <ModuleRow key={`${m.n}${m.n === now}`} m={m} audience={l.audience} index={index} open={m.n === now} />
                ))}
              </ol>
            </section>
          ))
        )}
        <section className="path-rest">
          <h2 className="label">Not ready yet</h2>
          <p className="muted">{planned.map((m) => `${m.n}. ${m.title}`).join(", ")}.</p>
          {Object.keys(p.done).length > 0 &&
            (sure ? (
              <div className="row">
                <span>Clear all progress in this browser? You can&apos;t undo this.</span>
                <button type="button" className="btn danger" onClick={() => (clearProgress(), setSure(false))}>
                  Clear it
                </button>
                <button type="button" className="btn" onClick={() => setSure(false)}>
                  Keep it
                </button>
              </div>
            ) : (
              <button type="button" className="textlink" onClick={() => setSure(true)}>
                Clear my progress
              </button>
            ))}
        </section>
      </div>
    </>
  );
}
