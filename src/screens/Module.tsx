import Link from "next/link";
import { Art, Rings } from "@/components/Art";
import { LabelRow, Star, Title, two } from "@/components/brand";
import { Inline } from "@/components/Markdown";
import { LabTile, UpNext } from "@/components/Tiles";
import { isReady, levelOf, MODULES } from "@/data/curriculum";
import { labById } from "@/data/labs";
import { moduleLook } from "@/data/look";
import { DoneCount, LessonTags, type PathEntry } from "./Learn";

/** What one lesson adds to the page of its module. */
export interface ModuleLesson extends PathEntry {
  /** The first thing a reader can do after it. */
  can: string;
}

export function ModuleScreen({ slug, lessons }: { slug: string; lessons: ModuleLesson[] }) {
  const ready = MODULES.filter(isReady);
  const m = MODULES.find((x) => x.slug === slug)!;
  const at = ready.indexOf(m);
  const before = ready[at - 1];
  const next = ready[at + 1];
  const look = moduleLook(m.n);
  const labs = [...new Set(m.labIds)].flatMap((id) => labById(id) ?? []);
  const s = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  return (
    <>
      <section className={`band page-top cover-band hue hue-${look.hue}`}>
        <Rings />
        <LabelRow left={`Module ${two(m.n)}`} right={levelOf(m).audience} />
        <div className="cover">
          <div>
            <h1 className="mega">
              <Title text={m.title} light={look.turn} accent />
            </h1>
            <p className="lead-in">{m.summary}</p>
          </div>
          <Art name={look.art} />
        </div>
        <div className="process">
          <p className="label">
            {s(lessons.length, "lesson")} <span aria-hidden>→</span> {s(labs.length, "lab")} <span aria-hidden>→</span> {s(lessons.length, "challenge")}
          </p>
          <Star size={24} />
        </div>
      </section>

      <section className="band">
        <LabelRow
          left="01 / The lessons"
          right={
            before && (
              <>
                Builds on <Link href={`/modules/${before.slug}`}>module {before.n}</Link>
              </>
            )
          }
        />
        <div className="intro">
          <h2 className="big">
            <Title text="One at a time" light="Each opens the next" />
          </h2>
          <DoneCount ids={lessons.map((l) => l.id)} />
        </div>
        <ol className="stops">
          {lessons.map((l, i) => (
            <li key={l.id}>
              <Link href={`/learn/${l.id}`}>
                <span className="ghost" aria-hidden>
                  {i + 1}
                </span>
                <span className="stop-name">
                  <h3>
                    <Title text={l.title} />
                  </h3>
                  <span className="muted">{l.summary}</span>
                </span>
                <LessonTags id={l.id} steps={l.steps} lab={l.lab} />
                <span className="circle" aria-hidden>
                  ↗
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section className="band dark">
        <LabelRow left="02 / The labs" right="Used in this module" />
        <div className="intro">
          <h2 className="big">
            <Title text="Try it yourself" light="No setup needed" />
          </h2>
        </div>
        <div className="lab-tiles">
          {labs.map((l) => (
            <LabTile key={l.id} lab={l} />
          ))}
        </div>
      </section>

      <section className="band stone">
        <LabelRow left="03 / What you take away" right="One thing from each lesson" />
        <div className="intro">
          <h2 className="big">
            <Title text="After this" light="You can do this" />
          </h2>
        </div>
        <ul className="skills">
          {lessons.map((l) => (
            <li key={l.id}>
              <h3 className="meta-label">{l.title}</h3>
              <p>
                <Inline text={l.can} />
              </p>
            </li>
          ))}
        </ul>
      </section>

      <UpNext
        href={next ? `/modules/${next.slug}` : "/learn"}
        label={next ? `Up next / ${two(next.n)}` : "Up next"}
        title={next ? next.title : "Back to the path"}
        light={next ? moduleLook(next.n).turn : "This is the last module that is ready"}
      />
    </>
  );
}
