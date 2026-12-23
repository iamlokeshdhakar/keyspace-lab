/**
 * Maintainers only: checks lessons while you write them, against the real source and docs.
 *   node scripts/check-lesson.mjs /path/to/redis /path/to/redis-docs content/0401-strings-sds.md ...
 * It finds every "src:" symbol in the checkout, and every redis.io link in the docs repository.
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { known, parseGlossary, parseLesson } from "./lib/lesson.mjs";
import { findSymbol } from "./lib/symbols.mjs";

const [root, docs, ...files] = process.argv.slice(2);
const errors = [];
const ctx = { ...known(), errors, glossary: parseGlossary(errors), version: "checked", line: (f, s) => { const n = findSymbol(root, f, s); return n > 0 ? n : 0; } };
for (const f of files) {
  const text = readFileSync(f, "utf8");
  const l = parseLesson(basename(f), text, ctx);
  if (!l) continue;
  const fail = (m) => ctx.errors.push(`${basename(f)}: ${m}`);
  for (const [, path] of text.matchAll(/https:\/\/redis\.io\/docs\/latest\/([\w./-]*)/g)) {
    const p = join(docs, "content", path.replace(/\/$/, ""));
    if (!existsSync(`${p}.md`) && !existsSync(join(p, "_index.md")) && !existsSync(join(p, "index.md"))) fail(`no docs page: ${path}`);
  }
  if (!l.refs.some((r) => r.kind === "doc" && r.url.startsWith("https://redis.io/docs/"))) fail("no link to the official docs");
  for (const k of ["problem", "check"]) if (!l.sections.some((s) => s.kind === k)) fail(`no ${k} section`);
  if (!l.objectives.length || !l.concepts.length || !l.minutes) fail("objectives, concepts or minutes missing");
  if (/[\u2014\u2013]/.test(text)) fail("uses a long dash");
  const words = text.replace(/```[\s\S]*?```/g, "").split(/\s+/).length;
  console.log(`${basename(f)}: ${words} words, ${l.sections.length} sections, ${l.refs.length} references`);
}
if (ctx.errors.length) { console.error(ctx.errors.join("\n")); process.exit(1); }
