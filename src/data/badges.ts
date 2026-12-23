import type { Progress } from "@/lib/progress";
import { CHALLENGES } from "./challenges";
import { MODULES, READY_LESSONS } from "./curriculum";
import { LABS } from "./labs";

export interface Badge {
  title: string;
  how: string;
  got: (p: Progress) => boolean;
}
const moduleDone = (p: Progress, ...ns: number[]) => ns.every((n) => (MODULES.find((m) => m.n === n)?.lessons ?? []).filter((l) => l.id).every((l) => p.done[l.id as string]));
export const BADGES: Badge[] = [
  { title: "First steps", how: "Finish modules 1, 2 and 3", got: (p) => moduleDone(p, 1, 2, 3) },
  { title: "Data types", how: "Finish modules 4 to 8, from strings to sorted sets", got: (p) => moduleDone(p, 4, 5, 6, 7, 8) },
  { title: "Memory", how: "Finish modules 10, 11 and 12", got: (p) => moduleDone(p, 10, 11, 12) },
  { title: "Safe data", how: "Finish modules 13 and 14, about saving to disk", got: (p) => moduleDone(p, 13, 14) },
  { title: "Many servers", how: "Finish modules 20 and 22, about replicas and clusters", got: (p) => moduleDone(p, 20, 22) },
  { title: "All labs", how: "Use every lab once", got: (p) => LABS.every((l) => p.labs[l.id]) },
  { title: "Problem solver", how: "Solve half of the challenges", got: (p) => CHALLENGES.filter((c) => p.challenges[c.id]).length >= CHALLENGES.length / 2 },
  { title: "All lessons", how: "Finish every lesson", got: (p) => READY_LESSONS.every((l) => p.done[l.id]) },
];
