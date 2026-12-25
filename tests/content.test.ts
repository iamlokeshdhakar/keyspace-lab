import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import glossary from "@/data/glossary.generated.json";
import raw from "@/data/lessons.generated.json";
import { CHALLENGES, near } from "@/data/challenges";
import { MODULES, READY_LESSONS } from "@/data/curriculum";
import { LABS } from "@/data/labs";
import commands from "@/data/reference/commands.json";
import { ERRORS } from "@/data/reference/errors";
import { SETTINGS } from "@/data/reference/settings";
import { TOPICS } from "@/data/reference/topics";
import { COMMANDS } from "@/engine/commands";
import { MiniRedis } from "@/engine/redis";
import { shuffled } from "@/components/Challenge";
import type { Content } from "@/lib/types";

const content = raw as unknown as Content;

describe("curriculum", () => {
  it("has the numbers that the plan and the readme give", () => {
    const plan = readFileSync("docs/PLAN.md", "utf8");
    const all = MODULES.reduce((n, m) => n + m.lessons.length, 0);
    expect(plan).toContain(`${MODULES.length} modules, ${all} lessons`);
    expect(plan).toContain(`- ${READY_LESSONS.length} lessons across`);
    expect(plan).toContain(`- ${LABS.length} labs, ${CHALLENGES.length} checked challenges`);
    expect(plan).toContain(`${glossary.length} words`);
    expect(readFileSync("README.md", "utf8")).toContain(`${READY_LESSONS.length} lessons, ${LABS.length} labs, ${CHALLENGES.length} checked exercises`);
  });
  it("has a file for every finished lesson, with the same title, and nothing left over", () => {
    expect(content.lessons.map((l) => l.id).sort()).toEqual(READY_LESSONS.map((l) => l.id).sort());
    for (const l of READY_LESSONS) expect(content.lessons.find((c) => c.id === l.id)?.title, l.id).toBe(l.title);
  });
  it("links only to lessons, labs and pages that exist", () => {
    const ok = new Set(["/learn", "/labs", "/playground", "/challenges", "/progress", "/internals", "/system-design", "/system-design/rate-limiter", "/reference", "/glossary", "/about", ...READY_LESSONS.map((l) => `/learn/${l.id}`), ...LABS.map((l) => `/labs/${l.id}`)]);
    for (const m of JSON.stringify(content).matchAll(/\]\((\/[^)]*)\)/g)) expect(ok.has(m[1]), m[1]).toBe(true);
    for (const g of content.atlas) for (const l of g.lessons) expect(ok.has(`/learn/${l}`), l).toBe(true);
  });
  it("gives every lesson objectives, terms, a check and sources", () => {
    for (const l of content.lessons) {
      const kinds = l.sections.map((s) => s.kind);
      expect(l.objectives.length, l.id).toBeGreaterThan(0);
      expect(l.concepts.length, l.id).toBeGreaterThan(0);
      expect(l.minutes, l.id).toBeGreaterThan(0);
      expect(kinds, l.id).toContain("problem");
      expect(kinds, l.id).toContain("check");
      expect(l.refs.some((r) => r.kind === "src") || l.refs.length > 1, l.id).toBe(true);
      expect(new Set(l.refs.map((r) => r.url)).size, l.id).toBe(l.refs.length);
    }
  });
  it("uses every lab and challenge in some lesson", () => {
    const blocks = content.lessons.flatMap((l) => l.sections.flatMap((s) => s.blocks));
    const labs = new Set(blocks.flatMap((b) => (b.t === "lab" ? [b.id] : [])));
    const ch = new Set(blocks.flatMap((b) => (b.t === "challenge" ? [b.id] : [])));
    expect(content.lessons.filter((l) => !l.refs.some((r) => r.kind === "doc" && r.url.startsWith("https://redis.io/docs/"))).map((l) => l.id)).toEqual([]);
    expect(LABS.filter((l) => !labs.has(l.id)).map((l) => l.id)).toEqual([]);
    expect(CHALLENGES.filter((c) => !ch.has(c.id)).map((c) => c.id)).toEqual([]);
    // Every exercise has an id of its own and stands in the lesson that it names. Two with one id would show the same exercise twice.
    const shown = content.lessons.flatMap((l) => l.sections.flatMap((s) => s.blocks).flatMap((b) => (b.t === "challenge" ? [`${b.id} in ${l.id}`] : [])));
    expect(CHALLENGES.map((c) => `${c.id} in ${c.lesson}`).filter((x) => !shown.includes(x))).toEqual([]);
    expect(new Set(CHALLENGES.map((c) => c.id)).size).toBe(CHALLENGES.length);
    for (const l of LABS) expect(MODULES.some((m) => m.n === l.module && m.lessons.some((x) => x.id)), l.id).toBe(true);
  });
});

describe("reference", () => {
  const planned = new Set(MODULES.flatMap((m) => m.lessons.map((l) => l.title)));
  it("points at lessons and labs of the course", () => {
    const lessons = new Set(READY_LESSONS.map((l) => l.id));
    const labs = new Set(LABS.map((l) => l.id));
    const all = [...TOPICS.flatMap((g) => g.items), ...SETTINGS.flatMap((g) => g.items), ...ERRORS];
    if (READY_LESSONS.length === planned.size) for (const x of all) expect(lessons.has(x.lesson), x.lesson).toBe(true);
    if (READY_LESSONS.length === planned.size) for (const x of TOPICS.flatMap((g) => g.items)) if (x.lab) expect(labs.has(x.lab), x.lab).toBe(true);
  });
  it("covers every command the simulator runs, and has no doubles", () => {
    const names = commands.map((c) => c.n);
    expect(new Set(names).size).toBe(names.length);
    const containers = new Set(names.map((n) => n.split(" ")[0].toLowerCase()));
    for (const c of Object.keys(COMMANDS)) if (c !== "help") expect(containers.has(c), c).toBe(true);
  });
});

describe("numbers in answers", () => {
  it("accepts one number in many forms, and says what is wrong with the others", () => {
    const big = (s: string) => near(80000)(s, "bytes");
    for (const s of ["80000", " 80,000 ", "80 000", "80,000 bytes", "80000B", "= 80000", "~80000", "about 80000", "80000.0"]) expect(big(s), s).toBe(true);
    for (const s of ["8000", "-80000", "800000 bytes"]) expect(big(s), s).toBe(false);
    for (const s of ["80 KB", "80k", "80000 MB", "80000 %", "eighty", "1e99", "80000 80000"]) expect(big(s), s).toBe("Type only the number, in bytes.");
    expect(big("80.000")).toContain("without a point");
    const small = (s: string) => near(1.55, 0.01)(s, "ms");
    for (const s of ["1.55", "1.550", "1.55 ms", "1.55 milliseconds"]) expect(small(s), s).toBe(true);
    expect(small("1,55")).toBe("Write decimals with a point, not with a comma: 1.55");
    expect(small("155")).toBe(false);
    expect(near(155)("1,55")).not.toBe(true);
    expect(near(101)("101 page", "pages")).toBe(true);
    expect(near(101)("x", "pages")).toBe("Type only the number of pages.");
  });
});

describe("challenges are really evaluated", () => {
  for (const c of CHALLENGES)
    it(`${c.id} (${c.type})`, () => {
      if (c.type === "terminal") {
        let clock = 1_000_000;
        const r = new MiniRedis({ now: () => (clock += 2) });
        for (const l of c.setup) expect(r.exec(l).reply.t, l).not.toBe("error");
        expect(c.goals.every((g) => g.ok(r, []))).toBe(false);
        for (const l of c.solution) r.exec(l);
        for (const g of c.goals) expect(g.ok(r, c.solution), g.label).toBe(true);
      } else if (c.type === "answer") {
        expect(c.ok(c.solution)).toBe(true);
        // A text is a refusal that says what is wrong with the way the answer is written.
        for (const bad of ["", "-1", "abc", "123456789"]) expect(c.ok(bad, c.unit), bad).not.toBe(true);
      } else if (c.type === "choice") for (const i of c.items) expect(i.options).toContain(i.answer);
      else {
        expect(shuffled(c.id, c.steps)).not.toEqual(c.steps);
        expect(shuffled(c.id, c.steps).slice().sort()).toEqual(c.steps.slice().sort());
      }
    });
});
