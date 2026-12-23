/**
 * Turns content/*.md into src/data/lessons.generated.json.
 *
 * It fails the build when a lesson points at a lab, a challenge or a Redis source symbol that
 * doesn't exist, so a reference can't rot quietly. The format is described in docs/AUTHORING.md.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { known, parseGlossary, parseLesson } from "./lib/lesson.mjs";

const index = JSON.parse(readFileSync("scripts/source-index.json", "utf8"));
const errors = [];
const glossary = parseGlossary(errors);
const ctx = { ...known(), glossary, errors, version: index.version, line: (file, sym) => index.symbols[`${file} ${sym}`] };
// A link to a planned lesson turns into plain words, and becomes a link again once that lesson is here.
const files = readdirSync("content").filter((f) => f.endsWith(".md")).sort();
const ready = new Set(files.map((f) => f.replace(/^\d+-/, "").replace(/\.md$/, "")));
const planned = new Set([...readFileSync("src/data/curriculum.ts", "utf8").matchAll(/\["([\w-]+)", "/g)].map((m) => m[1]).filter((id) => !ready.has(id)));
const unlink = (t) => t.replace(/\[([^\]]+)\]\(\/learn\/([\w-]+)\)/g, (all, words, id) => (planned.has(id) ? words : all));
const lessons = files.map((f) => parseLesson(f, unlink(readFileSync(join("content", f), "utf8")), ctx));
const usedIn = (id) => lessons.filter((l) => l?.concepts.includes(id)).map((l) => l.id);
writeFileSync("src/data/glossary.generated.json", JSON.stringify(glossary.terms.map((t) => ({ ...t, lessons: usedIn(t.id) }))) + "\n");
if (ctx.errors.length) {
  console.error("Content errors:\n  " + ctx.errors.join("\n  "));
  process.exit(1);
}
const atlas = JSON.parse(readFileSync("src/data/atlas.json", "utf8")).map((g) => ({ ...g, lessons: g.lessons.filter((id) => ready.has(id)) })).filter((g) => g.lessons.length).map((g) => ({
  ...g,
  items: g.items.map((it) => {
    const line = index.symbols[`${it.file} ${it.symbol}`];
    if (!line) throw new Error(`atlas symbol not indexed: ${it.file} ${it.symbol}`);
    const path = it.file.includes("/") ? it.file : `src/${it.file}`;
    return { ...it, line, url: `https://github.com/redis/redis/blob/${index.version}/${path}#L${line}` };
  }),
}));
writeFileSync("src/data/lessons.generated.json", JSON.stringify({ baseline: index.version, lessons, atlas }) + "\n");
writeFileSync("src/data/ready.generated.json", JSON.stringify(lessons.map((l) => l.id)) + "\n");
// Which lessons explain each command: mentions count once, a link to the command's page counts four times.
const names = JSON.parse(readFileSync("src/data/reference/commands.json", "utf8")).map((c) => c.n).sort((a, b) => b.length - a.length);
const uses = Object.fromEntries(names.map((n) => [n, []]));
for (const l of lessons) {
  let text = JSON.stringify([l.sections, l.objectives]);
  const linked = new Set(l.refs.flatMap((r) => /\/commands\/([\w.-]+)\/$/.exec(r.url)?.[1] ?? []));
  for (const n of names) {
    let score = linked.has(n.toLowerCase().replace(/ /g, "-")) ? 4 : 0;
    text = text.replace(new RegExp(`(?<![\\w.-])${n.replace(/[.]/g, "\\.")}(?![\\w.-]*[\\w])`, "g"), () => (score++, " "));
    if (score > 1) uses[n].push([l.id, score]);
  }
}
const best = (xs) => xs.sort((a, b) => b[1] - a[1]).filter((x, i) => i < 3 && x[1] >= xs[0][1] / 3).map((x) => x[0]);
writeFileSync("src/data/reference/uses.generated.json", JSON.stringify(Object.fromEntries(Object.entries(uses).filter(([, v]) => v.length).map(([n, v]) => [n, best(v)]))) + "\n");
console.log(`Built ${lessons.length} lessons and ${atlas.reduce((n, g) => n + g.items.length, 0)} source entries against Redis ${index.version}.`);
