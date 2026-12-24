/** The lesson player: steps, one page, the panels, and the progress that readers already have. */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LessonScreen } from "@/components/Lesson";
import { THEME_SCRIPT } from "@/components/Shell";
import places from "@/data/check-places.json";
import { content } from "@/lib/content";
import { questionsOf, toSteps } from "@/lib/steps";
import type { Block } from "@/lib/types";

const KEY = "keyspace-lab:v1";
const lesson = content.lessons.find((l) => l.id === "lists-quicklist")!;
const steps = toSteps(lesson);
const saved = () => JSON.parse(localStorage.getItem(KEY) ?? "{}");
const now = () => [...document.querySelectorAll(".lstep.on")].map((e) => e.id).join();
const press = (name: string | RegExp, i = 0) => fireEvent.click(screen.getAllByRole("button", { name, hidden: true })[i]!);
const open = (hash = "") => {
  history.replaceState(null, "", `/learn/${lesson.id}${hash}`);
  return render(<LessonScreen lesson={lesson} baseline={content.baseline} />);
};

describe("cutting lessons into steps", () => {
  it("puts every block and every question into exactly one step, in order", () => {
    for (const l of content.lessons) {
      const s = toSteps(l);
      const got = s.flatMap((x) => [...x.before, ...(x.show ? [x.show] : []), ...(x.tasks.length ? [x.tasks.join()] : []), ...x.after]);
      const key = (b: Block | string) => (typeof b === "string" ? b : b.t === "ol" ? b.items.join() : JSON.stringify(b));
      const all = [...l.sections.filter((x) => x.kind !== "next"), ...l.sections.filter((x) => x.kind === "next")].flatMap((x) => x.blocks).filter((b) => b.t !== "quiz");
      // A short sentence between a lab and its tasks moves in front of the lab. Everything else keeps its place.
      expect(got.map(key).sort(), l.id).toEqual(all.map(key).sort());
      expect(s.flatMap((x) => x.questions).sort(), l.id).toEqual(questionsOf(l).map((_, i) => i));
      expect(new Set(s.map((x) => x.id)).size, l.id).toBe(s.length);
      for (const x of s) expect(x.id, l.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    }
  });
  it("keeps the steps short", () => {
    const words = (b: Block): number => (b.t === "p" || b.t === "note" ? b.text.split(/\s+/).length : b.t === "ul" || b.t === "ol" ? b.items.join(" ").split(/\s+/).length : 0);
    for (const l of content.lessons) {
      const s = toSteps(l);
      expect(s.length, l.id).toBeGreaterThanOrEqual(10);
      expect(s.length, l.id).toBeLessThanOrEqual(24);
      for (const x of s) expect([...x.before, ...x.after].reduce((n, b) => n + words(b), 0), `${l.id}#${x.id}`).toBeLessThan(230);
    }
  });
  it("asks each question after a section that explains something", () => {
    expect(Object.keys(places).sort()).toEqual(content.lessons.map((l) => l.id).sort());
    for (const l of content.lessons) {
      const at = (places as Record<string, number[]>)[l.id]!;
      expect(at.length, l.id).toBe(questionsOf(l).length);
      for (const i of at) expect(["check", "challenge", "next", undefined], l.id).not.toContain(l.sections[i]?.kind);
    }
  });
});

describe("walking through a lesson", () => {
  it("shows one step, moves on, and puts the step in the address and the focus on its heading", () => {
    open();
    expect(document.querySelectorAll(".lstep")).toHaveLength(steps.length);
    expect(now()).toBe("start");
    press(/^Begin/);
    expect(now()).toBe(steps[1]!.id);
    expect(location.hash).toBe(`#${steps[1]!.id}`);
    expect(document.activeElement).toBe(document.querySelector(".lstep.on [data-head]"));
    expect(screen.getByText(`Step 2 of ${steps.length}`, { selector: ".sr" }).getAttribute("aria-live")).toBe("polite");
    expect(saved().steps[lesson.id]).toBe(steps[1]!.id);
    press("Back one step");
    expect(now()).toBe("start");
    expect(location.hash).toBe("");
  });
  it("follows the back button of the browser", async () => {
    open();
    press(/^Begin/);
    press("Next");
    expect(now()).toBe(steps[2]!.id);
    await act(async () => {
      history.back();
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(now()).toBe(steps[1]!.id);
  });
  it("opens the step in the address, and ignores one that doesn't exist", () => {
    const { unmount } = open(`#${steps[4]!.id}`);
    expect(now()).toBe(steps[4]!.id);
    unmount();
    open("#nothing-here");
    expect(now()).toBe("start");
  });
  it("moves with the arrow keys, but not from a field or a lab", () => {
    open();
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(now()).toBe(steps[1]!.id);
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    expect(now()).toBe("start");
    fireEvent.keyDown(document.querySelector(".bar-btn")!, { key: "ArrowRight" });
    expect(now()).toBe("start");
  });
  it("offers to continue where the reader stopped, and loads a lab only when its step opens", () => {
    const { unmount } = open(`#${steps[3]!.id}`);
    unmount();
    open();
    expect(document.querySelectorAll(".lab")).toHaveLength(0);
    press("Continue at step 4");
    expect(now()).toBe(steps[3]!.id);
    press("Back one step");
    press("Try the lab first");
    expect(document.querySelectorAll(".lstep.on.is-lab")).toHaveLength(1);
    expect(document.querySelector(".lstep.on")!.textContent).toContain("Task 1 of");
    press("Next task");
    expect(document.querySelector(".tasks li.on")!.textContent).toBe(document.querySelectorAll(".tasks li")[1]!.textContent);
  });
  it("lists the steps, leads back to the module, and marks the lesson as finished at the end", () => {
    open(`#${steps.at(-1)!.id}`);
    expect(document.querySelectorAll(".step-list li")).toHaveLength(steps.length);
    expect(document.querySelector(".bar-back")?.getAttribute("href")).toMatch(/^\/modules\/lists/);
    const next = document.querySelector<HTMLAnchorElement>(".dock a")!;
    expect(next.textContent).toContain("Next lesson");
    next.addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(next);
    expect(saved().done[lesson.id]).toBeGreaterThan(0);
  });
});

describe("one page and the panels", () => {
  it("shows everything on one page, remembers it for the next lesson, and goes back", () => {
    const player = () => document.querySelector(".player")!.className;
    const { unmount } = open();
    press("Everything on one page");
    expect(player()).toContain("all");
    expect(localStorage.getItem("lab-reading")).toBe("page");
    unmount();
    history.replaceState(null, "", `/learn/${content.lessons[0]!.id}`);
    render(<LessonScreen lesson={content.lessons[0]!} baseline="8.12.2" />);
    expect(player()).toContain("all");
    press("Back to one step at a time");
    expect(player()).not.toContain("all");
    expect(localStorage.getItem("lab-reading")).toBe("steps");
    press("One page");
    expect(player()).toContain("all");
  });
  it("opens the sources beside the lesson", () => {
    open();
    const panel = document.querySelector<HTMLDialogElement>('dialog[aria-label="Where these facts come from"]')!;
    expect(panel.open).toBe(false);
    press(/^Sources/);
    expect(panel.open).toBe(true);
    expect(panel.querySelectorAll('a[href^="https://"]')).toHaveLength(lesson.refs.length);
    press("Close: Where these facts come from");
    expect(panel.open).toBe(false);
  });
});

describe("what readers already have", () => {
  beforeEach(() => vi.resetModules());
  it("keeps progress that was saved before lessons had steps", async () => {
    const old = { done: { "what-is-redis": 1 }, quiz: { "what-is-redis": { right: 2, total: 3 } }, challenges: { "keep-five": 1 }, labs: { visits: 1 }, last: "what-is-redis", days: ["2026-12-21"] };
    localStorage.setItem(KEY, JSON.stringify(old));
    const p = await import("@/lib/progress");
    p.saveStep("lists-quicklist", "a-chain-of-blocks");
    expect(saved()).toMatchObject({ ...old, days: expect.arrayContaining(old.days), steps: { "lists-quicklist": "a-chain-of-blocks" } });
  });
  it("keeps the theme that was chosen under the older name", () => {
    localStorage.setItem("keyspace-lab:theme", "dark");
    window.eval(THEME_SCRIPT);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("lab-theme")).toBe("dark");
    expect(localStorage.getItem("keyspace-lab:theme")).toBeNull();
    localStorage.setItem("lab-theme", "light");
    window.eval(THEME_SCRIPT);
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});
