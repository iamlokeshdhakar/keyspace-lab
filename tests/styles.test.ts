/** Two things with one class name have broken pages before: a small box called "page" put its frame around eleven pages. */
import { globSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = ["src/app/globals.css", ...globSync("src/styles/*.css")].map((f) => readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "")).join("\n");
const selectors = [...css.matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1]!.trim().split(/,(?![^(]*\))/)).map((s) => s.trim()).filter((s) => s && !s.startsWith("@"));
/** Classes that have a rule of their own, such as `.row { … }`. */
const alone = new Set(selectors.flatMap((s) => /^\.([\w-]+)$/.exec(s)?.[1] ?? []));

it("a word that changes a class, as in `.words.full`, has no rule of its own", () => {
  /* `dark` is the theme of a band, and `.arch-top.band` is a band. */
  const meant = new Set(["dark", "band"]);
  const both = selectors.flatMap((s) =>
    s.split(/[\s>+~]+/).flatMap((part) => {
      const [first, ...more] = [...part.replace(/:[\w-]+(\([^)]*\))?/g, "").matchAll(/\.([\w-]+)/g)].map((m) => m[1]!);
      return more.filter((c) => c !== first && alone.has(c) && !meant.has(c)).map((c) => `${part} and .${c}`);
    }),
  );
  expect([...new Set(both)]).toEqual([]);
});
it("every screen that calls itself a page gets only the page's own rules", () => {
  expect(alone.has("page")).toBe(false);
  expect(selectors).toContain(".wrap.page");
});
it("the styles of the projects stay in the projects", () => {
  // A chart was once called "ending", like the last step of a lesson, and cut that step off.
  const own = readFileSync("src/styles/projects.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const heads = [...own.matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1]!.trim().split(/,(?![^(]*\))/)).map((s) => s.trim()).filter((s) => s && !s.startsWith("@"));
  expect(heads.length).toBeGreaterThan(20);
  expect(heads.filter((s) => !/\.(p-|project)/.test(s))).toEqual([]);
  const names = new Set(heads.flatMap((s) => [...s.matchAll(/\.((?:p-|project)[\w-]*)/g)].map((m) => m[1]!)));
  const others = globSync("src/**/*.tsx").filter((f) => !/screens[\\/]projects|RateLimiter|ProjectPage/.test(f));
  expect(others.length).toBeGreaterThan(50);
  expect(others.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/className=(?:"([^"]*)"|\{([^\n]*?)\}[\s>])/g)].flatMap((m) => (m[1] ?? m[2] ?? "").split(/[^\w-]+/)).filter((c) => names.has(c)).map((c) => `${f}: ${c}`))).toEqual([]);
});
