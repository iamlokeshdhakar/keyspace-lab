/**
 * Maintainers only: rebuilds scripts/source-index.json from a checkout of the baseline tag.
 *   git clone --depth 1 -b 8.12.2 https://github.com/redis/redis /tmp/redis
 *   node scripts/index-source.mjs /tmp/redis
 * It finds every "src: file symbol" reference in content/ and records the line where it is defined.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findSymbol } from "./lib/symbols.mjs";

const root = process.argv[2];
if (!root) throw new Error("Pass the path to a Redis checkout");
const version = /REDIS_VERSION "(.+)"/.exec(readFileSync(join(root, "src/version.h"), "utf8"))[1];
const wanted = new Map();
for (const f of readdirSync("content").filter((x) => x.endsWith(".md")))
  for (const m of readFileSync(join("content", f), "utf8").matchAll(/^- src: (\S+) (\S+)/gm)) wanted.set(`${m[1]} ${m[2]}`, [m[1], m[2]]);
for (const [file, sym] of JSON.parse(readFileSync("src/data/atlas.json", "utf8")).flatMap((g) => g.items.map((i) => [i.file, i.symbol]))) wanted.set(`${file} ${sym}`, [file, sym]);
const out = {};
const missing = [];
for (const [key, [file, sym]] of [...wanted].sort()) {
  const line = findSymbol(root, file, sym);
  if (line === -1) missing.push(key);
  else out[key] = line;
}
if (missing.length) {
  console.error("Not found:\n  " + missing.join("\n  "));
  process.exit(1);
}
writeFileSync("scripts/source-index.json", JSON.stringify({ version, symbols: out }, null, 1) + "\n");
console.log(`Indexed ${Object.keys(out).length} symbols at Redis ${version}.`);
