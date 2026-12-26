/** Faults that a check of the live site in a real browser found on 25 December 2026. */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BlockView } from "@/components/Blocks";
import Explorer from "@/components/architecture/Explorer";
import { Inline } from "@/components/Markdown";
import { FLOWS, VIEWS } from "@/data/architecture/index.ts";
import { CHALLENGES } from "@/data/challenges";
import { MODULES, READY_LESSONS } from "@/data/curriculum";
import { SourceLab } from "@/labs/operations/source";
import { content } from "@/lib/content";
import type { Block } from "@/lib/types";
import { MiniRedis } from "@/engine/redis";
import { LabFrame } from "@/components/ui";
import { ChallengesScreen, LabScreen } from "@/screens/Lists";
import { ReferenceScreen } from "@/screens/Reference";

const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
beforeEach(() => localStorage.clear());

describe("text", () => {
  it("has slanted words only where words are meant, never stars of a pattern", () => {
    const odd: string[] = [];
    const walk = (x: unknown, id: string) => {
      if (typeof x === "string") {
        for (const m of x.matchAll(/`[^`]+`|\*\*[^*]+\*\*|(\*[^*\s][^*]*\*)/g)) if (m[1] && !/^\*[A-Za-z][\w ,'-]{0,40}\*$/.test(m[1])) odd.push(`${id}: ${m[1]}`);
      } else if (Array.isArray(x)) x.forEach((y) => walk(y, id));
      else if (x && typeof x === "object" && (x as Block).t !== "code") Object.values(x).forEach((y) => walk(y, id));
    };
    for (const l of content.lessons) walk(l, l.id);
    expect(odd).toEqual([]);
  });
  it("keeps the numbers of a list that goes on after a code box", () => {
    const starts = content.lessons.find((l) => l.id === "ops-security")!.sections.flatMap((s) => s.blocks).flatMap((b) => (b.t === "ol" ? [b.start ?? 1] : []));
    expect(starts).toContain(2);
    expect(starts).toContain(6);
    render(<BlockView b={{ t: "ol", start: 6, items: ["Save the users."] }} />);
    expect(screen.getByRole("list").getAttribute("start")).toBe("6");
  });
  it("keeps a full stop beside the word before it", () => {
    render(<p><Inline text="It is [atomic](#term-atomic). Then it goes on." /></p>);
    expect(document.querySelector(".hug")!.textContent).toBe("atomic.");
    expect(document.querySelector("p")!.textContent).toContain("Then it goes on.");
    expect(document.querySelector("p")!.textContent!.match(/atomic\./g)).toHaveLength(1);
  });
});

describe("the exercises", () => {
  it("stand in the order of the lessons, and can be shown for one module", () => {
    render(<ChallengesScreen />);
    const modules = [...document.querySelectorAll(".item-btn")].map((b) => Number(/module (\d+)/.exec(b.textContent!)![1]));
    expect(modules).toHaveLength(CHALLENGES.length);
    expect(modules).toEqual([...modules].sort((a, b) => a - b));
    fireEvent.change(screen.getByLabelText("Module"), { target: { value: "32" } });
    const shown = document.querySelectorAll(".item-btn");
    const lessons = READY_LESSONS.filter((l) => l.module.n === 32).map((l) => l.id);
    expect(shown).toHaveLength(CHALLENGES.filter((c) => lessons.includes(c.lesson)).length);
  });
});

describe("the search for commands", () => {
  it("leads to the other tabs when the word is an error, like its own example", async () => {
    render(<ReferenceScreen />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "MOVED" } });
    await screen.findByText(/There are results in/);
    fireEvent.click(screen.getAllByRole("button", { name: /^Errors \(\d+\)$/ }).at(-1)!);
    expect(text()).toContain("MOVED");
  });
});

describe("the code of Redis, step by step", () => {
  it("scrolls the bright lines into view inside its own box", () => {
    const place = vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
      return this.parentElement?.classList.contains("src") ? [...this.parentElement.children].indexOf(this) * 22 : 0;
    });
    render(<SourceLab />);
    const box = document.querySelector<HTMLElement>(".src")!;
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    const first = [...box.children].findIndex((c) => c.classList.contains("on"));
    expect(first).toBeGreaterThan(0);
    expect(box.scrollTop).toBe(first * 22);
    expect(readFileSync("src/styles/operations.css", "utf8")).toMatch(/\.src \{[^}]*max-height/);
    place.mockRestore();
  });
  it("belongs to three modules, and its page lists the lessons of all three", () => {
    render(<LabScreen id="source" />);
    const names = document.querySelectorAll(".lab-lessons a");
    expect(names).toHaveLength(MODULES.filter((m) => m.n >= 33).flatMap((m) => m.lessons).length);
    expect(text()).toContain("Modules 33 to 35");
  });
});

describe("the map on a phone", () => {
  it("moves the lit parts of a question into the free half above the text", async () => {
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 800);
    const scroll = vi.fn();
    vi.stubGlobal("scrollBy", scroll);
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const top = this.classList.contains("arch-panel") ? 448 : 700;
      return { top, bottom: top + 40, left: 0, right: 100, width: 100, height: 40, x: 0, y: top, toJSON: () => ({}) };
    });
    render(<Explorer />);
    fireEvent.click(within(screen.getByRole("group", { name: "Step by step" })).getByRole("button", { name: "What happens when the primary fails?" }));
    await vi.waitFor(() => expect(scroll).toHaveBeenCalled());
    const by = (scroll.mock.calls.at(-1)![0] as ScrollToOptions).top!;
    expect(700 - by).toBeGreaterThanOrEqual(92);
    expect(740 - by).toBeLessThanOrEqual(448 - 8);
    rect.mockRestore();
    vi.unstubAllGlobals();
  });
  it("gives the map the free height in the large view", () => {
    const css = readFileSync("src/styles/architecture.css", "utf8");
    const phone = css.slice(css.indexOf("@media (max-width: 767px)"));
    expect(phone).toMatch(/\.arch\.large \{[^}]*grid-template-rows: auto minmax\(0, 1fr\)/);
    expect(css).toContain(".arch.large:not(.open) .arch-panel { display: none; }");
  });
});

describe("the map", () => {
  const inside = (r: readonly number[], q: readonly number[]) => q[0]! >= r[0]! && q[1]! >= r[1]! && q[0]! + q[2]! <= r[0]! + r[2]! && q[1]! + q[3]! <= r[1]! + r[3]!;
  const apart = (r: readonly number[], q: readonly number[]) => q[0]! >= r[0]! + r[2]! || r[0]! >= q[0]! + q[2]! || q[1]! >= r[1]! + r[3]! || r[1]! >= q[1]! + q[3]!;
  it("has every component either in a group or outside of it, and no empty room below", () => {
    for (const v of VIEWS)
      for (const shape of ["wide", "tall"] as const) {
        for (const f of v.frames) for (const b of v.boxes) expect(inside(f[shape], b[shape]) || apart(f[shape], b[shape]), `${v.id} ${shape}: ${b.key} in ${f.name}`).toBe(true);
        const low = Math.max(...[...v.boxes, ...v.frames].map((x) => x[shape][1] + x[shape][3]));
        expect(v.size[shape][1] - low, `${v.id} ${shape}`).toBeLessThan(30);
      }
  });
  it("names the new primary after a failure", () => {
    const steps = FLOWS.find((f) => f.id === "failover")!.steps;
    expect(steps[4]!.now).toEqual({ replica2: "New primary" });
    for (const f of FLOWS) for (const s of f.steps) for (const k of Object.keys(s.now ?? {})) expect(VIEWS.find((v) => v.id === f.view)!.boxes.map((b) => b.key)).toContain(k);
    render(<Explorer />);
    fireEvent.click(within(screen.getByRole("group", { name: "Step by step" })).getByRole("button", { name: "What happens when the primary fails?" }));
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: /^Next/ }));
    expect(screen.getByRole("button", { name: /Replica 2.*In this step: New primary/ }).textContent).toBe("New primary");
  });
});

describe("a result below the edge of the screen", () => {
  it("is announced by a button that leads there, and only then", async () => {
    const Toy = () => {
      const [n, setN] = useState(0);
      return (
        <LabFrame id="visits">
          <button type="button" onClick={() => setN(n + 1)}>Go</button>
          <p id="result">{n} lost</p>
        </LabFrame>
      );
    };
    let top = 2000;
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return { top: this.id === "result" ? top : 10, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) };
    });
    const go = vi.fn();
    Element.prototype.scrollIntoView = go;
    render(<Toy />);
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    fireEvent.click(await screen.findByRole("button", { name: "More changed below" }));
    expect(go.mock.contexts[0]).toBe(document.getElementById("result"));
    top = 300;
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    await new Promise((r) => setTimeout(r, 350));
    expect(screen.queryByRole("button", { name: "More changed below" })).toBeNull();
    rect.mockRestore();
  });
});

describe("the hint that more has changed below", () => {
  const Lock = () => {
    const [n, setN] = useState(0);
    return (
      <LabFrame id="visits">
        <button type="button" aria-pressed={n > 0} className={n ? "on" : ""} onClick={() => setN(n + 1)}>Go</button>
        <p id="top">{n > 1 ? "changed" : "same"}</p>
        <ol className="log">{Array.from({ length: n }, (_, i) => <li key={i}>line {i}</li>)}</ol>
        <nav className="dock">bar</nav>
      </LabFrame>
    );
  };
  it("counts the list of what happened only when nothing else changed in view, and minds the step bar", async () => {
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const at = this.className === "dock" ? 690 : this.closest(".log") ? 700 : 100;
      return { top: at, bottom: at + 20, left: 0, right: 0, width: 10, height: 20, x: 0, y: at, toJSON: () => ({}) };
    });
    render(<Lock />);
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    await screen.findByRole("button", { name: "More changed below" });
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    await new Promise((r) => setTimeout(r, 350));
    expect(screen.queryByRole("button", { name: "More changed below" })).toBeNull();
    rect.mockRestore();
  });
  it("is not needed for the code of Redis: the page moves to the bright lines and their explanation by itself", () => {
    const scroll = vi.fn();
    vi.stubGlobal("scrollBy", scroll);
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const at = this.classList.contains("src") ? 500 : this.classList.contains("src-note") ? 800 : 0;
      return { top: at, bottom: at + 200, left: 0, right: 0, width: 10, height: 200, x: 0, y: at, toJSON: () => ({}) };
    });
    render(<SourceLab />);
    expect(scroll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Next step" }));
    expect((scroll.mock.calls[0][0] as ScrollToOptions).top).toBe(1000 - innerHeight + 10);
    rect.mockRestore();
    vi.unstubAllGlobals();
  });
});

describe("small things", () => {
  it("explains the 8 bytes for the end of a key beside the size", () => {
    const r = new MiniRedis();
    r.exec("SETEX code 60 1234567");
    expect(r.notes.join(" ")).toContain("8 more bytes");
  });
});
