import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Explorer from "@/components/architecture/Explorer";
import { SETTING, placeOf } from "@/components/architecture/Fact";
import { route, troubles } from "@/components/architecture/geometry.ts";
import { FACTS, FLOWS, GAPS, LINKS, PARTS, VIEWS, everyFact, factsOf, linkOf, linksOf, partOf, viewOf } from "@/data/architecture/index.ts";
import { READY_LESSONS } from "@/data/curriculum";
import { LABS } from "@/data/labs";
import { ArchitectureScreen, ArchitectureSourcesScreen, ArchitectureTextScreen } from "@/screens/Architecture";

const lessons = new Set(READY_LESSONS.map((l) => l.id));
describe("the content", () => {
  it("fills every section of every component", () => {
    for (const p of PARTS) {
      for (const [k] of FACTS) expect(p[k].length, `${p.id}.${k}`).toBeGreaterThan(0);
      expect(linksOf(p.id).length, `${p.id} stands alone`).toBeGreaterThan(0);
      expect(p.lessons.length, p.id).toBeGreaterThan(0);
      for (const l of p.lessons) expect(lessons.has(l), `${p.id}: ${l}`).toBe(true);
      for (const l of p.labs ?? []) expect(LABS.some((x) => x.id === l), `${p.id}: ${l}`).toBe(true);
      for (const [name] of p.settings ?? []) expect(SETTING[name]?.v, name).toBeTruthy();
    }
    expect(new Set(PARTS.map((p) => p.id)).size).toBe(PARTS.length);
  });
  it("has a checked address for every source, and a source for all that isn't marked as simplified", () => {
    for (const x of [...everyFact(), ...LINKS]) {
      if (x.kind !== "simplified") expect(x.src.length).toBeGreaterThan(0);
      for (const s of x.src) expect(placeOf(s)?.u, s).toMatch(/^https:\/\/(redis\.io\/docs\/latest\/|github\.com\/redis\/redis\/blob\/8\.12\.2\/)/);
    }
    const simplified = everyFact().filter((x) => x.kind === "simplified").length;
    expect(simplified / everyFact().length).toBeLessThan(0.15);
  });
  it("names connections once, between real components", () => {
    const seen = new Set<string>();
    for (const l of LINKS) {
      const k = `${l.from}>${l.to}`;
      expect(seen.has(k), k).toBe(false);
      seen.add(k);
      expect(partOf(l.from), k).toBeTruthy();
      expect(partOf(l.to), k).toBeTruthy();
    }
  });
  it("shows every component in at least one view, and every arrow is a named connection", () => {
    for (const p of PARTS) expect(VIEWS.some((v) => v.boxes.some((b) => b.part === p.id)), p.id).toBe(true);
    for (const v of VIEWS) {
      const part = (k: string) => v.boxes.find((x) => x.key === k)!.part;
      for (const a of v.arrows) expect(linkOf(part(a.from), part(a.to)), `${v.id}: ${a.from}>${a.to}`).toBeTruthy();
    }
  });
  it("draws no box and no arrow over another box, on a wide and on a narrow screen", () => {
    for (const v of VIEWS) for (const s of ["wide", "tall"] as const) expect(troubles(v, s), `${v.id} ${s}`).toEqual([]);
  });
  it("moves data only along arrows of the view", () => {
    for (const x of FLOWS) {
      const v = viewOf(x.view), arrows = new Set(route(v, "wide").map((l) => l.key)), keys = new Set(v.boxes.map((b) => b.key));
      for (const s of x.steps) {
        for (const k of [...s.on, ...(s.move ?? []), ...(s.down ?? [])]) expect(keys.has(k), `${x.id}: ${k}`).toBe(true);
        s.move?.slice(1).forEach((to, i) => expect(arrows.has(`${s.move![i]}>${to}`), `${x.id}: ${s.move![i]}>${to}`).toBe(true));
      }
    }
  });
  it("uses short sentences and no dashes", () => {
    const texts = [...everyFact().map((x) => x.text), ...PARTS.map((p) => p.line), ...VIEWS.flatMap((v) => [v.line, v.asks]), ...GAPS.map((g) => g.text), ...PARTS.flatMap((p) => (p.settings ?? []).map((s) => s[1]))];
    expect(texts.flatMap((t) => t.split(/(?<=[.?!])\s+/)).filter((s) => s.split(/\s+/).length > 25)).toEqual([]);
    expect(texts.filter((t) => /[–—]/.test(t))).toEqual([]);
  });
  it("links every open topic to a component that says what the code does", () => {
    for (const g of GAPS) {
      expect(factsOf(partOf(g.part)).some((x) => x.kind === "code"), g.id).toBe(true);
      expect(lessons.has(g.lesson!), g.id).toBe(true);
    }
  });
});

describe("the explorer", () => {
  let frames: (() => void)[] = [];
  beforeEach(() => {
    history.replaceState(null, "", "/architecture");
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (x: () => void) => frames.push(x));
    Element.prototype.scrollTo = (() => {}) as never;
    globalThis.scrollBy = (() => {}) as never;
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const draw = () => act(() => frames.splice(0).forEach((x) => x()));
  const press = (el: HTMLElement) => {
    fireEvent.click(el);
    draw();
  };
  const panel = () => within(screen.getByRole("complementary"));
  const views = () => within(screen.getByRole("group", { name: "Views" }));
  const box = (key: string) => document.querySelector<HTMLElement>(`[data-key="${key}"]`)!;

  it("opens a component with all its sections, lights its connections and gives the focus back", () => {
    render(<Explorer />);
    press(box("aofbuf"));
    expect(document.activeElement?.textContent).toBe("AOF buffer");
    expect(panel().getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["What it is", "Why Redis needs it", "How it works", "What is inside", "What it is connected to", "Settings", "Performance and design", "Learn more here", "All its sources", "See it in another view"]);
    expect(panel().getAllByText("Officially documented").length).toBeGreaterThan(0);
    expect(box("aofbuf").getAttribute("aria-pressed")).toBe("true");
    expect(box("aoffiles").className).toContain("near");
    expect(box("sentinel").className).toContain("dim");
    expect(location.search).toBe("?part=aofbuf");
    fireEvent.keyDown(document.body, { key: "Escape" });
    draw();
    expect(document.activeElement).toBe(box("aofbuf"));
    expect(location.search).toBe("");
  });
  it("keeps the component when the view changes, and jumps to a connected one", () => {
    render(<Explorer />);
    press(box("keytable"));
    press(views().getByRole("button", { name: "How a key is found" }));
    expect(box("keytable").getAttribute("aria-pressed")).toBe("true");
    press(panel().getAllByRole("button", { name: "Hash table (dict)" })[0]!);
    expect(box("dict").getAttribute("aria-pressed")).toBe("true");
    press(within(screen.getByRole("navigation", { name: "You are looking at" })).getByRole("button", { name: /^Cluster/ }));
    expect(panel().getByRole("heading", { level: 2, name: "Redis Cluster" })).toBeTruthy();
  });
  it("finds any component from the list", () => {
    render(<Explorer />);
    for (const p of PARTS) {
      fireEvent.change(screen.getByRole("combobox", { name: "Go to a component" }), { target: { value: p.id } });
      draw();
      expect(panel().getByRole("heading", { level: 2 }).textContent, p.id).toBe(p.name);
    }
  });
  it("shows every step of every question", () => {
    render(<Explorer />);
    for (const x of FLOWS) {
      press(screen.getByRole("button", { name: x.question }));
      expect(location.search).toBe(`?flow=${x.id}`);
      x.steps.forEach((s, i) => {
        expect(panel().getByText(`Step ${i + 1} of ${x.steps.length}`)).toBeTruthy();
        expect(panel().getByRole("heading", { level: 3, name: s.title })).toBeTruthy();
        for (const k of s.down ?? []) expect(box(k).className).toContain("down");
        if (i < x.steps.length - 1) press(panel().getByRole("button", { name: "Next step" }));
      });
    }
  });
  it("plays a question by itself, and stops at the end", () => {
    vi.useFakeTimers();
    render(<Explorer />);
    press(screen.getByRole("button", { name: "What happens when the primary fails?" }));
    expect(box("primary").className).toContain("down");
    press(panel().getByRole("button", { name: "Play" }));
    act(() => void vi.advanceTimersByTime(7001));
    expect(panel().getByText("Step 2 of 6")).toBeTruthy();
    press(panel().getByRole("button", { name: "Pause" }));
    act(() => void vi.advanceTimersByTime(20000));
    expect(panel().getByText("Step 2 of 6")).toBeTruthy();
    press(panel().getByRole("button", { name: "Play" }));
    for (let i = 0; i < 6; i++) act(() => void vi.advanceTimersByTime(7001));
    expect(panel().getByText("Step 6 of 6")).toBeTruthy();
    expect(panel().getByRole("button", { name: "Play" })).toBeTruthy();
  });
  it("works with the arrow keys, and opens at the address it is given", () => {
    history.replaceState(null, "", "/architecture?part=election");
    render(<Explorer />);
    expect(panel().getByRole("heading", { level: 2 }).textContent).toBe("Election in the cluster");
    press(views().getByRole("button", { name: "The whole server" }));
    box("client").focus();
    fireEvent.keyDown(box("client"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(box("conn"));
    fireEvent.keyDown(box("conn"), { key: "ArrowDown" });
    expect(document.activeElement).toBe(box("reply"));
  });
  it("never takes the wheel from the page, except to zoom or in the large view", () => {
    render(
      <div>
        <p>Rest</p>
        <Explorer />
      </div>,
    );
    const wheel = (o: object = {}) => {
      const e = new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true, ...o });
      act(() => void document.querySelector(".arch-canvas")!.dispatchEvent(e));
      return e.defaultPrevented;
    };
    expect(wheel()).toBe(false);
    expect(wheel({ ctrlKey: true })).toBe(true);
    press(screen.getByRole("button", { name: "Large view" }));
    expect(screen.getByText("Rest").hasAttribute("inert")).toBe(true);
    expect(wheel()).toBe(true);
    fireEvent.keyDown(document.body, { key: "Escape" });
    draw();
    expect(screen.getByText("Rest").hasAttribute("inert")).toBe(false);
  });
});

describe("the pages around it", () => {
  afterEach(cleanup);
  it("says how sure each statement is, and what the documentation leaves open", () => {
    render(<ArchitectureScreen />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/^Look inside Redis/);
    for (const g of GAPS) expect(screen.getByRole("heading", { level: 3, name: g.topic })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Read the text/ }).getAttribute("href")).toBe("/architecture/text");
  });
  it("has every component and every question as text", () => {
    const { container } = render(<ArchitectureTextScreen />);
    expect(container.querySelectorAll("details")).toHaveLength(PARTS.length + FLOWS.length);
    for (const p of PARTS) expect(container.querySelector(`#${p.id}`)!.textContent, p.id).toContain(p.how[0]!.text);
  });
  it("lists every quoted place", () => {
    const { container } = render(<ArchitectureSourcesScreen />);
    expect(container.querySelectorAll("q").length).toBe(new Set([...everyFact(), ...LINKS].flatMap((x) => x.src)).size);
  });
});
