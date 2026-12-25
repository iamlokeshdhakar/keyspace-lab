/** Modules 33 to 35: pieces of the source code, step by step. scripts/check-walkthroughs.mjs compares them with Redis itself. */
import { fireEvent, render, screen } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OPERATIONS as CHALLENGES } from "@/data/challenges/operations";
import { OPERATIONS as LABS } from "@/data/labs/operations";
import { WALKTHROUGHS } from "@/data/walkthroughs";
import { SourceLab } from "@/labs/operations/source";

const click = (name: string | RegExp, i = 0) => fireEvent.click(screen.getAllByRole("button", { name })[i]);
const text = () => document.body.textContent ?? "";

describe("walkthroughs", () => {
  const all = Object.entries(WALKTHROUGHS);
  it("has one per file, and the lab offers each of them once", () => {
    const files = readdirSync("content/walkthroughs").map((f) => f.replace(/\.json$/, "")).sort();
    expect(all.map(([id]) => id).sort()).toEqual(files);
    expect(LABS.find((l) => l.id === "source")!.variants!.map(([id]) => id).sort()).toEqual(files);
    expect(files.length).toBeGreaterThan(4);
  });
  it.each(all)("%s is well formed", (_, w) => {
    expect(w.title && w.intro && w.symbol).toBeTruthy();
    expect(w.file).toMatch(/^[a-z_0-9]+\.[ch]$/);
    expect(w.line).toBeGreaterThan(0);
    expect(w.lines.length).toBeGreaterThan(4);
    expect(w.lines.length).toBeLessThan(40);
    for (const l of w.lines) expect(l).not.toMatch(/[\n\t]/);
    expect(w.steps.length).toBeGreaterThanOrEqual(4);
    for (const s of w.steps) {
      expect(s.from).toBeGreaterThanOrEqual(1);
      expect(s.to).toBeGreaterThanOrEqual(s.from);
      expect(s.to).toBeLessThanOrEqual(w.lines.length);
      expect(w.lines.slice(s.from - 1, s.to).some((l) => l.trim())).toBe(true);
      expect(s.note.length).toBeGreaterThanOrEqual(20);
      expect(s.note).not.toMatch(/[\u2013\u2014!]$/);
      for (const v of Object.values(s.vars)) expect(typeof v).toBe("string");
    }
    expect(w.steps.some((s) => Object.keys(s.vars).length)).toBe(true);
  });
  it("is used by the source lessons, each of which has one", () => {
    const lessons = readdirSync("content").filter((f) => /^3[345]\d\d-/.test(f));
    expect(lessons).not.toHaveLength(0);
    const used = new Set<string>();
    for (const f of lessons) {
      const ids = [...readFileSync(`content/${f}`, "utf8").matchAll(/^:::lab source (\S+)/gm)].map((m) => m[1]);
      expect(ids.length, f).toBeGreaterThan(0);
      for (const id of ids) used.add(id);
    }
    expect([...used].sort()).toEqual(all.map(([id]) => id).sort());
  });
  it.each(all)("%s can be stepped through", (id, w) => {
    const { container } = render(<SourceLab variant={id} />);
    expect(text()).toContain(w.title);
    const lit = () => container.querySelectorAll(".src > div.on").length;
    w.steps.forEach((s, i) => {
      expect(text()).toContain(`Step ${i + 1} of ${w.steps.length}`);
      expect(text()).toContain(s.note);
      expect(lit()).toBe(s.to - s.from + 1);
      if (i < w.steps.length - 1) click("Next step");
    });
    expect(screen.getByRole("button", { name: "Next step" })).toHaveProperty("disabled", true);
    click("Back");
    expect(text()).toContain(`Step ${w.steps.length - 1} of`);
    click("Step 1");
    expect(screen.getByRole("button", { name: "Back" })).toHaveProperty("disabled", true);
  });
  it("shows what a value was before", () => {
    render(<SourceLab variant="call" />);
    click("Next step");
    expect(text()).toContain("was 41");
  });
});


describe("challenges about the source", () => {
  it("has the order of main()", () => {
    const c = CHALLENGES.find((x) => x.id === "startup-order")!;
    if (c.type !== "order") throw new Error("not an order");
    expect(c.steps).toHaveLength(7);
  });
});

describe("the numbers in the walkthroughs of module 34", () => {
  const step = (id: string, i: number) => WALKTHROUGHS[id].steps[i].vars;
  it("add up", () => {
    expect(step("kvobj-set", 3).size).toBe(String(16 + 1 + (6 + 2) + (4 + 4)));
    expect(step("btree-rank", 2).rank).toBe(String(17 + 60 + 72));
    expect(step("btree-rank", 5)["gives back"]).toBe(String(5000 - 1649 - 1));
    expect(step("sds-make-room", 6)["asked for"]).toBe(String(3 + 2 * (50 + 8) + 1));
    expect(step("quicklist-push", 2)["size after it"]).toBe(String(8120 + 100 + 8));
  });
});
