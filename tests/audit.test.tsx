/** Mistakes that the audit of December 2026 found, and rules for plain English. docs/AUDIT.md lists them. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ErrorPage from "@/app/error";
import { Shell } from "@/components/Shell";
import { LessonScreen } from "@/components/Lesson";
import { GLOSSARY } from "@/data/glossary";
import raw from "@/data/lessons.generated.json";
import { LABS } from "@/data/labs";
import { MiniRedis } from "@/engine/redis";
import { globMatch, splitArgs } from "@/engine/util";
import { matches } from "@/lib/search";
import { GlossaryScreen } from "@/screens/Glossary";
import type { Block, Content } from "@/lib/types";

const KEY = "keyspace-lab:v1";
const content = raw as unknown as Content;
const text = () => document.body.textContent ?? "";
afterEach(() => localStorage.clear());

describe("saved progress", () => {
  it("keeps what another tab saved", async () => {
    vi.resetModules();
    const a = await import("@/lib/progress");
    a.finishLesson("one");
    const other = JSON.parse(localStorage.getItem(KEY)!);
    localStorage.setItem(KEY, JSON.stringify({ ...other, done: { ...other.done, two: 2 } }));
    a.finishLesson("three");
    expect(Object.keys(JSON.parse(localStorage.getItem(KEY)!).done).sort()).toEqual(["one", "three", "two"]);
  });
  it("survives damaged data", async () => {
    for (const bad of ['{"done":null,"quiz":null,"challenges":null,"labs":null,"days":null}', '{"days":{}}', '{"quiz":{"a":1}}', "not json", "[]", "7"]) {
      localStorage.setItem(KEY, bad);
      vi.resetModules();
      const p = await import("@/lib/progress");
      p.finishLesson("x");
      const s = JSON.parse(localStorage.getItem(KEY)!);
      expect(s.done.x, bad).toBeGreaterThan(0);
      expect(s.quiz, bad).toEqual({});
      expect(p.streak(s.days), bad).toBe(1);
    }
  });
  it("offers a way out when a page fails", () => {
    localStorage.setItem(KEY, "{}");
    const reset = vi.fn();
    render(<ErrorPage error={new Error("x")} reset={reset} />);
    fireEvent.click(screen.getByRole("button", { name: /Remove my saved progress/ }));
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(reset).toHaveBeenCalled();
  });
});

describe("odd input", () => {
  it("keeps an emoji inside quotes whole", () => {
    const r = new MiniRedis({});
    for (const q of ['"👋"', "'👋'", "👋"]) {
      r.exec(`SET k ${q}`);
      expect(r.exec("STRLEN k").reply, q).toMatchObject({ v: 4n });
    }
    expect(splitArgs('"a\\"b" "\\x41"')).toEqual(['a"b', "A"]);
  });
  it("doesn't mistake JavaScript names for commands", () => {
    const r = new MiniRedis({});
    for (const w of ["constructor", "__proto__", "toString"]) expect(r.exec(w).reply.t).toBe("error");
  });
  it("matches patterns with many stars quickly", () => {
    const t = Date.now();
    expect(globMatch("*a*a*a*a*a*a*a*b", "a".repeat(400))).toBe(false);
    expect(Date.now() - t).toBeLessThan(200);
    for (const [p, s, ok] of [["a*c", "abc", true], ["a*c", "abcd", false], ["*", "", true], ["a?c", "ac", false], ["[a-c]x*", "bxyz", true], ["[^a]", "a", false], ["\\*", "*", true], ["a**", "a", true], ["", "", true], ["", "a", false]] as const) expect(globMatch(p, s), `${p} ${s}`).toBe(ok);
  });
  it("finds words in any order", () => {
    expect(matches("key set", "SET", "Save a value under a key")).toBe(true);
    expect(matches("key zebra", "SET", "Save a value under a key")).toBe(false);
  });
});

describe("the menu on phones", () => {
  it("takes the focus, closes with Escape or a press outside, and gives the focus back", async () => {
    render(<Shell>x</Shell>);
    const open = screen.getByRole("button", { name: "Open the menu" });
    open.focus();
    fireEvent.click(open);
    await act(async () => {});
    const card = document.getElementById("menu")!;
    expect(card.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await act(async () => {});
    expect(card.className).not.toContain("open");
    expect(document.activeElement).toBe(open);
    fireEvent.click(open);
    await act(async () => {});
    fireEvent.pointerDown(document.body);
    await act(async () => {});
    expect(card.className).not.toContain("open");
  });
});

describe("plain English", () => {
  const strings: { at: string; s: string }[] = [];
  const walk = (at: string, bs: Block[]) => {
    for (const b of bs) {
      if (b.t === "p" || b.t === "note") strings.push({ at, s: b.text });
      else if (b.t === "ul" || b.t === "ol") b.items.forEach((s) => strings.push({ at, s }));
      else if (b.t === "reveal") walk(at, b.blocks);
      else if (b.t === "quiz") b.questions.forEach((q) => strings.push({ at, s: q.q }, { at, s: q.why }, ...q.options.map((o) => ({ at, s: o.text }))));
    }
  };
  for (const l of content.lessons) {
    strings.push({ at: l.id, s: l.summary });
    l.sections.forEach((s) => walk(l.id, s.blocks));
  }
  for (const l of LABS) strings.push({ at: `lab ${l.id}`, s: `${l.goal} ${l.limits}` }, ...Object.values(typeof l.start === "string" ? { a: l.start } : (l.start ?? {})).map((s) => ({ at: `lab ${l.id}`, s })));
  const plain = (s: string) => s.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/`[^`]*`/g, "x").replace(/\*/g, "");

  it("keeps sentences short", () => {
    const long = strings.flatMap(({ at, s }) => plain(s).split(/(?<=[.?!:])\s+/).filter((x) => x.split(/\s+/).length > 32).map((x) => `${at}: ${x}`));
    expect(long).toEqual([]);
  });
  it("avoids figures of speech that a learner has to guess", () => {
    const no = /pull(ing|s|ed)? the plug|on the wire|crosses the wire|for free\b|under the hood|out of the box|the bill|keep an eye|rule of thumb|a no-brainer|at the end of the day|bite you|shoot yourself|walks? the (keyspace|table|dataset)/i;
    expect(strings.filter(({ s }) => no.test(s)).map(({ at, s }) => `${at}: ${s.slice(0, 90)}`)).toEqual([]);
  });
  it("gives every lesson a summary and explained words, and every lab a purpose and a first step", () => {
    for (const l of content.lessons) {
      expect(l.summary.split(/\s+/).length, l.id).toBeGreaterThan(15);
      expect(l.concepts.length, l.id).toBeGreaterThan(2);
      expect(l.sections.some((s) => s.kind === "example") || JSON.stringify(l.sections).includes("example"), l.id).toBe(true);
    }
    for (const l of LABS) expect(!!l.goal && !!l.start, l.id).toBe(true);
  });
  it("explains each word once, with an example where one helps", () => {
    expect(new Set(GLOSSARY.map((t) => t.id)).size).toBe(GLOSSARY.length);
    for (const t of GLOSSARY) expect(t.def.split(/\s+/).length, t.term).toBeGreaterThan(2);
    expect(GLOSSARY.filter((t) => t.ex).length / GLOSSARY.length).toBeGreaterThan(0.6);
  });
  it("shows a meaning when a word is pressed", async () => {
    render(<LessonScreen lesson={content.lessons[0]} baseline="8.12.2" />);
    const w = document.querySelector<HTMLButtonElement>(".word")!;
    const def = document.getElementById(w.getAttribute("aria-controls")!)!;
    expect(def.hidden).toBe(true);
    fireEvent.click(w);
    expect(def.hidden).toBe(false);
    expect(def.textContent!.length).toBeGreaterThan(20);
  });
  it("searches the word list", () => {
    render(<GlossaryScreen />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "replica" } });
    expect(text()).toContain("Failover");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzzz" } });
    expect(text()).toContain("No word matches");
  });
});

describe("The stylesheets", () => {
  /** Every rule for one class alone, outside @media, in the order of the page: [class, its properties]. */
  function baseRules(css: string) {
    const rules: [string, string[]][] = [];
    const open: string[] = [];
    let part = "";
    for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
      if (ch === "{") open.push(part.trim());
      if (ch === "}") {
        const props = part.split(";").map((d) => d.split(":")[0]!.trim()).filter(Boolean);
        const selector = open.pop() ?? "";
        if (!open.length) for (const s of selector.split(",")) if (/^\.[\w-]+$/.test(s.trim())) rules.push([s.trim(), props]);
      }
      part = ch === "{" || ch === "}" ? "" : part + ch;
    }
    return rules;
  }
  /** Classes that two rules both try to style. The second rule wins, so one of the two parts looks broken. */
  function usedTwice(css: string) {
    const seen = new Map<string, Set<string>>();
    const twice = new Set<string>();
    for (const [name, props] of baseRules(css)) {
      const before = seen.get(name) ?? new Set<string>();
      if (props.some((p) => !p.startsWith("--") && before.has(p))) twice.add(name);
      seen.set(name, new Set([...before, ...props]));
    }
    return [...twice];
  }
  const css = [join("src", "app", "globals.css"), ...readdirSync(join("src", "styles")).sort().map((f) => join("src", "styles", f))].map((f) => readFileSync(f, "utf8")).join("\n");

  it("never use one class name for two different things", () => {
    expect(baseRules(css).length).toBeGreaterThan(100);
    expect(usedTwice(css)).toEqual([]);
  });
  it("would notice it", () => {
    expect(usedTwice(".term { font: 14px mono; } .term { font: inherit; }")).toEqual([".term"]);
    expect(usedTwice(".a { color: red; } @media (max-width: 1px) { .a { color: blue; } } .a, .b { margin: 0; }")).toEqual([]);
  });
  it("keep the frame of the page out of the labs", () => {
    // A lab card once had the class "app" of the page frame, and became as tall as the screen.
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : f.name.endsWith(".tsx") ? [join(dir, f.name)] : []));
    const classes = (file: string) => {
      const out = new Set<string>();
      for (const [, a, b] of readFileSync(file, "utf8").matchAll(/className=(?:"([^"]*)"|\{([^\n]*?)\}[\s>])/g)) for (const t of [a ?? "", ...[...(b ?? "").matchAll(/["`]([^"`]*)["`]/g)].map((m) => m[1])]) for (const c of t.replace(/\$\{.*/, "").split(/\s+/)) if (/^[a-z][\w-]*$/i.test(c)) out.add(c);
      return out;
    };
    // Only a rule for the class alone can reach a lab. ".theme-switch .track" can't.
    const alone = (c: string) => new RegExp(`(^|[},\\n])\\s*\\.${c}\\s*[{,]`).test(css);
    const frame = new Set([join("src", "components", "Shell.tsx"), join("src", "components", "Tiles.tsx"), join("src", "screens", "Learn.tsx"), join("src", "screens", "Module.tsx")].flatMap((f) => [...classes(f)]).filter(alone));
    expect(frame.has("float")).toBe(true);
    // Small helpers that are meant for every place.
    const shared = new Set(["row", "btn", "small", "muted", "sr-only", "cap"]);
    const clash = files(join("src", "labs")).flatMap((f) => [...classes(f)].filter((c) => frame.has(c) && !shared.has(c)).map((c) => `${f}: ${c}`));
    expect(clash).toEqual([]);
  });
  it("keep the terminal apart from the explained words", () => {
    render(<LessonScreen lesson={content.lessons[0]!} baseline="8.12.2" />);
    expect(document.querySelectorAll(".word").length).toBeGreaterThan(0);
    expect(document.querySelectorAll(".word.term, button.term").length).toBe(0);
  });
});
