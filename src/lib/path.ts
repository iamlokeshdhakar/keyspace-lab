import { READY_LESSONS } from "@/data/curriculum";
import type { PathEntry } from "@/screens/Learn";
import { content, lessonById } from "./content";
import { toSteps } from "./steps";

/** A text without the marks of the lesson files. */
export const plain = (s: string) => s.replace(/\[\[([^\]|]+)(\|[^\]]+)?\]\]/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*`]/g, "");
const entry = (id: string, module: number): PathEntry => {
  const l = lessonById(id)!;
  return {
    id,
    module,
    title: l.title,
    summary: plain(l.summary).split(/(?<=[.?!]) /)[0]!,
    words: [...l.concepts.map((c) => c.replace(/-/g, " ")), ...l.sections.map((s) => s.title), ...l.objectives].map(plain).join(" "),
    steps: toSteps(l).length,
    lab: l.sections.some((s) => s.blocks.some((b) => b.t === "lab")),
  };
};
/** The lessons as the path shows them. It is made while the site is built, so the page doesn't carry all lessons. */
export const pathIndex = (): PathEntry[] => READY_LESSONS.filter((l) => content.lessons.some((x) => x.id === l.id)).map((l) => entry(l.id, l.module.n));
