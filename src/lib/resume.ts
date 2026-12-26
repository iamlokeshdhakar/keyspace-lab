import { lessonContext, READY_LESSONS } from "@/data/curriculum";
import type { Progress } from "./progress";

/** Where "Continue" leads: the lesson that was open last, or if it is finished, the next open one after it. Null when all are finished. */
export function resumeAt(p: Pick<Progress, "last" | "done">) {
  const at = READY_LESSONS.findIndex((l) => l.id === p.last);
  if (at >= 0 && !p.done[p.last!]) return lessonContext(p.last!)!;
  const next = [...READY_LESSONS.slice(at + 1), ...READY_LESSONS.slice(0, at + 1)].find((l) => !p.done[l.id!]);
  return next ? lessonContext(next.id!)! : null;
}
export const started = (p: Pick<Progress, "last" | "done">) => READY_LESSONS.some((l) => l.id === p.last || p.done[l.id!]);
