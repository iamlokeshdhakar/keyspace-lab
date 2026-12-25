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
