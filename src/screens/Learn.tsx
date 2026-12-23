"use client";
import Link from "next/link";
import { LabelRow, PageHead, Title, two } from "@/components/brand";
import { isReady, LEVELS, READY_LESSONS } from "@/data/curriculum";
import { useProgress } from "@/lib/progress";

const count = (n: number) => `${n} lesson${n > 1 ? "s" : ""}`;

export function LevelList() {
  const p = useProgress();
  return (
    <div className="levels">
      {LEVELS.map((l) => (
        <div key={l.n} className="level">
          <div>
            <span className="meta-label">
              {two(l.n)} / {l.audience}
            </span>
            <h3>
              <Title text={l.title} />
            </h3>
          </div>
          <div className="mods">
            {l.modules.filter(isReady).map((m) => {
              const ready = m.lessons.filter((x) => x.id);
              const done = ready.filter((x) => p.done[x.id as string]).length;
              const next = ready.find((x) => !p.done[x.id as string]) ?? ready[0];
              const body = (
                <>
                  <span className="n">{m.n}</span>
                  <span>
                    <b>{m.title}</b>
                    <span className="sum">{m.summary}</span>
                  </span>
                </>
              );
              return (
                next && (
                <Link key={m.n} className="mod" href={`/learn/${next.id}`}>
                  {body}
                  <span className={`tag ${done === ready.length ? "ok" : done ? "hot" : ""}`}>{done ? `${done} of ${ready.length} done` : count(ready.length)}</span>
                </Link>
                )
              );
            })}
            {l.modules.some((m) => !isReady(m)) && (
              <p className="small muted" style={{ margin: "10px 0 4px" }}>
                <strong>Not ready yet:</strong>{" "}
                {l.modules
                  .filter((m) => !isReady(m))
                  .map((m) => `${m.n}. ${m.title}`)
                  .join(", ")}
                .
              </p>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export function LearnScreen() {
  const p = useProgress();
  const done = READY_LESSONS.filter((l) => p.done[l.id]).length;
  return (
    <div className="wrap">
      <PageHead label="01 / Lessons" right={`${READY_LESSONS.length} lessons ready`} title="All lessons" light="In the best order">
        A module is a small group of lessons on one topic, and each one builds on the one before. New to Redis? Start with module 1. You only need to know a little programming. If you already use Redis at work, module 4 is a good place to start.
      </PageHead>
      <div className="row" style={{ maxWidth: 520 }}>
        <div className="progress" style={{ flex: 1 }} role="progressbar" aria-label="Lessons finished" aria-valuemin={0} aria-valuemax={READY_LESSONS.length} aria-valuenow={done}>
          <i style={{ width: `${(done / READY_LESSONS.length) * 100}%` }} />
        </div>
        <span className="small">
          You finished {done} of {READY_LESSONS.length} lessons
        </span>
      </div>
      <h2 className="sr">Levels</h2>
      <div style={{ marginTop: 34 }}>
        <LevelList />
      </div>
      <section className="section">
        <LabelRow left="List of lessons" right="Press a module to see its lessons" />
        <h2 className="sr">List of lessons</h2>
        {LEVELS.flatMap((l) => l.modules).filter(isReady).map((m) => (
          <details key={m.n} className="ref-row">
            <summary>
              <strong>
                {m.n}. {m.title}
              </strong>
              <span className="muted">{m.summary}</span>
              <span className="muted small">{count(m.lessons.filter((x) => x.id).length)}</span>
            </summary>
            <ol style={{ margin: "0 0 20px" }}>
              {m.lessons
                .filter((x) => x.id)
                .map((x) => (
                  <li key={x.id}>
                    <Link href={`/learn/${x.id}`}>{x.title}</Link>
                  </li>
                ))}
            </ol>
          </details>
        ))}
      </section>
    </div>
  );
}
