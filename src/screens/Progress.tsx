"use client";
import Link from "next/link";
import { useState } from "react";
import { Go, LabelRow, PageHead, Star } from "@/components/brand";
import { Btn, Stats } from "@/components/ui";
import { BADGES } from "@/data/badges";
import { CHALLENGES } from "@/data/challenges";
import { lessonContext, levelOf, MODULES, READY_LESSONS } from "@/data/curriculum";
import { LABS } from "@/data/labs";
import { clearProgress, streak, useProgress, type Progress } from "@/lib/progress";

/** Lessons to look at again: a quiz below full marks, or a finished lesson with an unsolved challenge. */
export function weakAreas(p: Progress): { id: string; title: string; why: string }[] {
  return READY_LESSONS.flatMap((l) => {
    const q = p.quiz[l.id];
    const open = CHALLENGES.find((c) => c.lesson === l.id && !p.challenges[c.id]);
    if (q && q.right < q.total) return [{ id: l.id, title: l.title, why: `${q.right} of ${q.total} right in the questions` }];
    if (p.done[l.id] && open) return [{ id: l.id, title: l.title, why: `finished, but the challenge "${open.title}" is not solved` }];
    return [];
  });
}

export function ProgressScreen() {
  const p = useProgress();
  const [sure, setSure] = useState(false);
  const done = READY_LESSONS.filter((l) => p.done[l.id]).length;
  const next = READY_LESSONS.find((l) => !p.done[l.id]) ?? null;
  const resume = (p.last && !p.done[p.last] && lessonContext(p.last)) || next;
  const level = next ? levelOf(next.module) : null;
  const weak = weakAreas(p);
  const started = MODULES.filter((m) => m.lessons.some((l) => l.id));
  const days = streak(p.days);
  return (
    <div className="wrap page">
      <PageHead label="My progress" right="Saved in this browser" title="My progress" light="Only you can see it">
        This page remembers what you finished. It is saved only in this browser, on this device. If you clear the browser&apos;s data or use another computer, it starts from zero.
      </PageHead>
      {resume ? (
        <div className="row" style={{ marginBottom: 22 }}>
          <Go href={`/learn/${resume.id}`}>
            {done || p.last ? "Continue" : "Start"}: {resume.title}
          </Go>
          <span className="muted">
            {level && `You are on level ${level.n}, ${level.title}.`}
          </span>
        </div>
      ) : (
        <p>You&apos;ve finished every lesson that is ready.</p>
      )}
      <Stats
        items={[
          ["Lessons finished", `${done} of ${READY_LESSONS.length}`],
          ["Challenges solved", `${CHALLENGES.filter((c) => p.challenges[c.id]).length} of ${CHALLENGES.length}`],
          ["Labs used", `${LABS.filter((l) => p.labs[l.id]).length} of ${LABS.length}`],
          ["Days in a row", days],
        ]}
      />
      <section className="section">
        <LabelRow left="01 / Read these again" />
        <h2 className="sr">Read these again</h2>
        {weak.length ? (
          <ul className="items">
            {weak.map((w) => (
              <li key={w.id}>
                <Link className="item" href={`/learn/${w.id}`}>
                  <span className="no" aria-hidden>
                    ↗
                  </span>
                  <b>{w.title}</b>
                  <span>{w.why}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nothing here yet. A lesson appears here if you answered a question wrongly, or if you finished it but did not solve its challenge.</p>
        )}
      </section>
      <section className="section">
        <LabelRow left="02 / Modules" />
        <h2 className="sr">Modules</h2>
        <div className="bars" style={{ marginTop: 14 }}>
          {started.map((m) => {
            const ready = m.lessons.filter((l) => l.id);
            const n = ready.filter((l) => p.done[l.id as string]).length;
            return (
              <div key={m.n} className="bar wide">
                <span>
                  {m.n}. {m.title}
                </span>
                <span className="t">
                  <i style={{ width: `${(n / ready.length) * 100}%`, background: "var(--persist)" }} />
                </span>
                <span className="v">
                  {n} of {ready.length}
                </span>
              </div>
            );
          })}
        </div>
      </section>
      <section className="section">
        <LabelRow left="03 / Badges" />
        <h2 className="sr">Badges</h2>
        <ul className="badges" style={{ marginTop: 14 }}>
          {BADGES.map((b) => {
            const got = b.got(p);
            return (
              <li key={b.title} className={got ? "got" : ""}>
                <Star />
                <span>
                  <b>{b.title}</b>
                  {got ? "Reached" : b.how}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="section">
        <LabelRow left="04 / Start over" />
        <h2 className="sr">Start over</h2>
        {sure ? (
          <div className="row">
            <span>This removes all your progress from this browser. You can&apos;t get it back.</span>
            <Btn kind="danger" onClick={() => (clearProgress(), setSure(false))}>
              Yes, remove it
            </Btn>
            <Btn onClick={() => setSure(false)}>No, keep it</Btn>
          </div>
        ) : (
          <Btn onClick={() => setSure(true)}>Remove my progress</Btn>
        )}
      </section>
    </div>
  );
}
