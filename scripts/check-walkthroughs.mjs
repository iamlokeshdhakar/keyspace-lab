/**
 * Maintainers only: compares every excerpt in content/walkthroughs with a checkout of the baseline.
 *   node scripts/check-walkthroughs.mjs /path/to/redis
 * It fails if an excerpt isn't exactly what the file says at that line, or if it lies outside its function.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { findSymbol } from "./lib/symbols.mjs";

const root = process.argv[2];
if (!root) throw new Error("Pass the path to a Redis checkout");
const dir = "content/walkthroughs";
let bad = 0;
for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
  const w = JSON.parse(readFileSync(join(dir, f), "utf8"));
  const src = readFileSync(join(root, "src", w.file), "utf8").split("\n");
  const at = w.lines.findIndex((l, i) => src[w.line - 1 + i] !== l);
  const start = findSymbol(root, w.file, w.symbol);
  const end = src.findIndex((l, i) => i >= start && l === "}") + 1;
  const now = src.findIndex((_, i) => w.lines.every((l, k) => src[i + k] === l)) + 1;
  if (at !== -1) {
    bad++;
    console.error(`${f}: line ${w.line + at} of ${w.file} differs.${now ? ` The excerpt is now at line ${now}.` : " The code has changed."}`);
  } else if (start < 1 || w.line < start || w.line > end) {
    bad++;
    console.error(`${f}: the excerpt isn't inside ${w.symbol}, which is at lines ${start} to ${end}.`);
  } else console.log(`${f}: ${w.file}:${w.line}, ${w.lines.length} lines, ${w.steps.length} steps`);
}
if (bad) process.exit(1);
