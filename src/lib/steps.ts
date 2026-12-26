import places from "@/data/check-places.json";
import type { Block, Lesson } from "./types";

/**
 * Cuts a lesson into the steps that a reader walks through. Nothing is rewritten: every block of the lesson is in
 * exactly one step, in its original order. A step has a little text and at most one thing to look at.
 */
export type StepKind = "start" | "read" | "lab" | "check" | "challenge" | "finish";
export interface Step {
  kind: StepKind;
  /** The name of the step in the address, for example /learn/lists-quicklist#a-chain-of-blocks. */
  id: string;
  title: string;
  /** Position in lesson.sections, and which part of that section this is. */
  section?: number;
  part: number;
  parts: number;
  /** Text, then the thing to look at (a table, a long example, a lab, a challenge), then more text. */
  before: Block[];
  show?: Block;
  /** The things to do in a lab. */
  tasks: string[];
  after: Block[];
  /** Positions in questionsOf(lesson). */
  questions: number[];
}

export const questionsOf = (l: Lesson) => l.sections.flatMap((s) => s.blocks).flatMap((b) => (b.t === "quiz" ? b.questions : []));
/** For each question, the section after which it is asked. Without an entry it comes after the last section that explains something. */
function placesOf(l: Lesson): number[] {
  const own = (places as Record<string, number[]>)[l.id] ?? [];
  const last = l.sections.findLastIndex((s) => !["check", "challenge", "next"].includes(s.kind));
  return questionsOf(l).map((_, i) => own[i] ?? last);
}

const plain = (t: string) => t.replace(/\]\([^)]*\)/g, "").replace(/[[\]*`]/g, "");
/** Rough reading size. 1 is a normal paragraph. */
function size(b: Block): number {
  switch (b.t) {
    case "p":
      return plain(b.text).length / 330;
    case "note":
      return plain(b.text).length / 330 + 0.35;
    case "ul":
    case "ol":
      return plain(b.items.join("")).length / 330 + b.items.length * 0.12;
    case "code":
      return 0.25 + b.text.split("\n").length * 0.12;
    case "reveal":
      return 0.25;
    default:
      return 0;
  }
}
const weigh = (l: Block[]) => l.reduce((n, b) => n + size(b), 0);
/** Tables and longer pieces of code stand beside the text. A line or two of code is part of it. */
const isShow = (b: Block) => b.t === "table" || (b.t === "code" && b.text.split("\n").length > 4);
/** A sentence like "Create a list:" belongs to what follows it. */
const leadsIn = (b?: Block) => b?.t === "p" && /:\**$|^\*\*[^*]+\*\*$/.test(b.text.trim());

type Beat = Pick<Step, "before" | "show" | "after" | "tasks">;
const LIMIT = 2.9;
const LIMIT_BESIDE = 2.3;
const LIMIT_AFTER = 1.6;

function beats(blocks: Block[]): Beat[] {
  const out: Beat[] = [];
  let cur: Beat = { before: [], after: [], tasks: [] };
  const flush = () => {
    if (cur.before.length || cur.show || cur.after.length) out.push(cur);
    cur = { before: [], after: [], tasks: [] };
  };
  /** Starts a new step, and takes a sentence that leads into the next block along. */
  const turn = () => {
    const from = cur.show ? cur.after : cur.before;
    // Such a sentence alone is no step. It waits for its block.
    if (!cur.show && from.length === 1 && leadsIn(from[0])) return;
    const lead = leadsIn(from.at(-1)) && (from.length > 1 || cur.show) ? from.pop() : undefined;
    flush();
    if (lead) cur.before.push(lead);
  };
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    if (b.t === "quiz") continue;
    if (b.t === "lab" || b.t === "challenge") {
      // One short paragraph right before a lab says what it is for, so it goes along.
      const last = cur.show ? undefined : cur.before.at(-1);
      const lead = last?.t === "p" && size(last) < 1 ? cur.before.pop() : undefined;
      flush();
      cur = { before: lead ? [lead] : [], show: b, after: [], tasks: [] };
      if (b.t === "lab") {
        if (blocks[i + 1]?.t === "p" && blocks[i + 2]?.t === "ol") cur.before.push(blocks[++i]!);
        const next = blocks[i + 1];
        if (next?.t === "ol") {
          cur.tasks = next.items;
          i++;
        }
        while (blocks[i + 1] && (["reveal", "note"].includes(blocks[i + 1]!.t) || (blocks[i + 1]!.t === "p" && i + 2 === blocks.length))) cur.after.push(blocks[++i]!);
      }
      flush();
      continue;
    }
    if (isShow(b)) {
      if (cur.show || weigh(cur.before) > LIMIT_BESIDE) turn();
      cur.show = b;
      continue;
    }
    const w = size(b);
    if (cur.show) {
      if (cur.after.length && weigh(cur.after) + w > LIMIT_AFTER) turn();
    } else if (cur.before.length && weigh(cur.before) + w > LIMIT) turn();
    (cur.show ? cur.after : cur.before).push(b);
  }
  flush();
  // A single short paragraph doesn't need a step of its own: it closes the step before it.
  return out.reduce<Beat[]>((l, b) => {
    const p = l.at(-1);
    const lab = (x: Beat) => x.show?.t === "lab" || x.show?.t === "challenge";
    if (p && !b.show && !lab(p) && !lab(b) && weigh(b.before) < 0.8) {
      const to = p.show ? p.after : p.before;
      if (weigh(to) + weigh(b.before) < (p.show ? 2.3 : 3.6)) {
        to.push(...b.before);
        return l;
      }
    }
    return [...l, b];
  }, []);
}

const slug = (t: string) => {
  const s = plain(t).toLowerCase().replace(/'/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return s.length <= 44 ? s : s.slice(0, 44).replace(/-[^-]*$/, "");
};

export function toSteps(lesson: Lesson): Step[] {
  const none = { part: 1, parts: 1, before: [], after: [], tasks: [], questions: [] };
  const asked = placesOf(lesson);
  const steps: Step[] = [{ ...none, kind: "start", id: "start", title: lesson.title }];
  const used = new Set(["start", "finish"]);
  const name = (want: string) => {
    let id = want;
    for (let n = 2; used.has(id); n++) id = `${want}-${n}`;
    used.add(id);
    return id;
  };
  const ending: Block[] = [];
  lesson.sections.forEach((s, i) => {
    if (s.kind === "next") return void ending.push(...s.blocks);
    const bs = beats(s.blocks);
    bs.forEach((b, j) => {
      const kind = b.show?.t === "lab" ? "lab" : b.show?.t === "challenge" ? "challenge" : "read";
      steps.push({ ...b, kind, id: name(slug(s.title)), title: s.title, section: i, part: j + 1, parts: bs.length, questions: [] });
    });
    const questions = asked.flatMap((at, q) => (at === i ? [q] : []));
    if (questions.length) steps.push({ ...none, kind: "check", id: name("check"), title: questions.length > 1 ? "Quick checks" : "Quick check", questions });
  });
  steps.push({ ...none, kind: "finish", id: "finish", title: lesson.sections.find((s) => s.kind === "next")?.title ?? "What comes next", before: ending });
  return steps;
}
