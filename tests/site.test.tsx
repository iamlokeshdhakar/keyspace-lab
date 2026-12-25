/** The pages around the lessons: the bar, the path, the modules and the labs. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { ART_NAMES } from "@/components/Art";
import { NAV, Shell } from "@/components/Shell";
import { isReady, LEVELS, MODULES, READY_LESSONS } from "@/data/curriculum";
import { LABS } from "@/data/labs";
import { HUES, labLook, moduleLook } from "@/data/look";
import { lessonById } from "@/lib/content";
import { pathIndex } from "@/lib/path";
import { finishLesson } from "@/lib/progress";
import { AboutScreen } from "@/screens/About";
import { LearnScreen } from "@/screens/Learn";
import { LabScreen, LabsScreen } from "@/screens/Lists";
import { ModuleScreen } from "@/screens/Module";

const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const index = pathIndex();
beforeEach(() => localStorage.clear());

describe("the bar and the foot", () => {
  it("lead to every page, and nothing stands at the side", () => {
    render(<Shell>x</Shell>);
    expect(document.querySelector(".sidebar, aside")).toBeNull();
    const foot = within(screen.getByRole("navigation", { name: "All pages, at the end" }));
    for (const [href, label] of NAV) expect(foot.getByRole("link", { name: new RegExp(`^${label}`) }).getAttribute("href")).toBe(href);
    fireEvent.click(screen.getAllByRole("button", { name: "Open the menu" })[0]!);
    expect(within(screen.getByRole("dialog", { name: "Menu" })).getAllByRole("link")).toHaveLength(NAV.length);
  });
});

describe("the page about this site", () => {
  it("says what is still planned, and its links lead to pages of the menu", () => {
    render(<AboutScreen />);
    expect(text()).toContain("All 35 modules are ready. Of the 13 projects, one is ready.");
    const inside = [...document.querySelectorAll("a")].map((a) => a.getAttribute("href")!).filter((h) => h.startsWith("/") && !h.startsWith("/labs/"));
    expect(inside.filter((h) => !NAV.some(([to]) => to === h))).toEqual([]);
  });
});

describe("the path", () => {
  it("holds every lesson, finds one, and filters by level", () => {
    render(<LearnScreen index={index} />);
    expect(index.map((e) => e.id)).toEqual(READY_LESSONS.map((l) => l.id));
    expect(document.querySelectorAll(".lesson-row")).toHaveLength(READY_LESSONS.length);
    expect(document.querySelectorAll("details[open]")).toHaveLength(1);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "skip list" } });
    expect(document.querySelector(".lesson-row")?.textContent).toMatch(/skip list/i);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzzz" } });
    expect(text()).toContain("Nothing matches");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Beginner" }));
    expect(document.querySelectorAll(".path-stops > li")).toHaveLength(3);
  });
  it("has every module ready, and a button for every audience", () => {
    expect(MODULES.filter((m) => !isReady(m) || m.lessons.some((l) => !l.id))).toEqual([]);
    render(<LearnScreen index={index} />);
    for (const a of new Set(LEVELS.map((l) => l.audience))) {
      fireEvent.click(screen.getByRole("button", { name: a }));
      expect(document.querySelectorAll(".path-stops > li")).toHaveLength(LEVELS.filter((l) => l.audience === a).flatMap((l) => l.modules).length);
    }
    expect(text()).not.toContain("Not ready yet");
  });
  it("shows what is done", async () => {
    finishLesson(index[0]!.id);
    render(<LearnScreen index={index} />);
    await waitFor(() => expect(text()).toContain(`1 of ${index.length} lessons done`));
    expect(text()).toContain("1 of 5 done");
  });
});

describe("modules and labs", () => {
  it("have a colour, a drawing and a second line each", () => {
    for (const m of MODULES) {
      const l = moduleLook(m.n);
      expect(HUES).toContain(l.hue);
      expect(ART_NAMES, m.slug).toContain(l.art);
      expect(l.turn.length).toBeGreaterThan(5);
    }
    for (const l of LABS) {
      expect(ART_NAMES, l.id).toContain(labLook(l.id).art);
      expect(labLook(l.id).turn.length, l.id).toBeGreaterThan(3);
    }
  });
  it("lists the lessons and labs of a module", () => {
    const m = MODULES.find((x) => x.slug === "strings")!;
    render(<ModuleScreen slug={m.slug} lessons={index.filter((e) => e.module === m.n).map((e) => ({ ...e, can: lessonById(e.id)!.objectives[0]! }))} />);
    expect(document.querySelectorAll(".stops li")).toHaveLength(m.lessons.length);
    expect(document.querySelectorAll(".lab-tiles a")).toHaveLength(2);
    expect(text()).toContain("Up next / 05");
  });
  it("shows every lab once, in a group", () => {
    render(<LabsScreen />);
    expect([...document.querySelectorAll(".lab-tiles a")].map((a) => a.getAttribute("href")).sort()).toEqual(LABS.map((l) => `/labs/${l.id}`).sort());
    const linked = new Set([...document.querySelectorAll('a[href^="/modules/"]')].map((a) => a.getAttribute("href")));
    expect(linked.size).toBe(MODULES.filter(isReady).length);
  });
  it("puts the controls beside the stage, in most labs", async () => {
    let beside = 0;
    for (const l of LABS) {
      render(<LabScreen id={l.id} />);
      await waitFor(() => expect(document.querySelector(".lab-stage")).not.toBeNull(), { timeout: 5000 });
      expect(document.querySelector(".lab-stage")!.children.length, l.id).toBeGreaterThan(0);
      if (document.querySelector(".lab-side")?.querySelector("button, input, select, textarea")) beside++;
      cleanup();
    }
    expect(beside).toBeGreaterThan(LABS.length * 0.8);
  });
});
