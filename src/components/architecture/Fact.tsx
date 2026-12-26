import Link from "next/link";
import { READY_LESSONS } from "@/data/curriculum";
import generated from "@/data/architecture/sources.generated.json";
import { isCode, type Fact as F, type Kind } from "@/data/architecture/types.ts";

interface Place {
  /** The page or file, the section or function in it, and the address. */
  t: string;
  s?: string;
  u: string;
}
const SOURCES = generated.sources as Record<string, Place>;
export const SETTING = generated.settings as Record<string, { v: string; u: string }>;
export const CHECKED = generated.docs;

/** The three kinds of statement, in the words the reader sees. */
export const KINDS: Record<Kind, { name: string; means: string }> = {
  documented: { name: "Officially documented", means: "The official Redis documentation says it, or the settings file redis.conf, which the documentation names as its own reference. The link leads to the section." },
  code: { name: "From the source code", means: "The documentation doesn't say it, but the code of Redis 8.12.2 shows it. The link leads to the line." },
  simplified: { name: "Simplified", means: "A short picture made for this course. If a source stands beside it, the words go further than the source does." },
};
export const KindBadge = ({ kind }: { kind: Kind }) => <span className={`arch-kind ${kind}`}>{KINDS[kind].name}</span>;

export const placeOf = (src: string): Place => SOURCES[src]!;
/** The copied words of a source, without the place in front. */
export const quoteOf = (src: string) => src.slice(src.indexOf(": ") + 2);
/** Each place once, even if two of its sentences stand behind the statement. */
export const places = (srcs: readonly string[]) => [...new Map(srcs.map((x) => [placeOf(x).u, x])).values()];

export function SourceLink({ src }: { src: string }) {
  const p = placeOf(src);
  return (
    <a href={p.u} target="_blank" rel="noreferrer">
      {isCode(src) ? `${p.t}${p.s ? `, ${p.s}` : ""}` : p.s ? `${p.t}: ${p.s}` : p.t}
      <span aria-hidden> ↗</span>
      <span className="sr"> (opens in a new tab)</span>
    </a>
  );
}
export const lessonName = (id: string) => READY_LESSONS.find((l) => l.id === id)?.title ?? id;
export const LessonLink = ({ id }: { id: string }) => <Link href={`/learn/${id}`}>{lessonName(id)}</Link>;

/** One statement, what kind it is, and where it comes from. */
export function Fact({ fact }: { fact: F }) {
  return (
    <div className="arch-fact">
      <p>{fact.text}</p>
      <p className="arch-src">
        <KindBadge kind={fact.kind} />
        {places(fact.src).map((x) => (
          <SourceLink key={x} src={x} />
        ))}
      </p>
    </div>
  );
}
