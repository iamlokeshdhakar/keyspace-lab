/**
 * Maintainers only: rebuilds src/data/reference/commands.json.
 *   node scripts/build-reference.mjs /path/to/redis-docs
 * Names, syntax, versions and complexity are read from the documentation's command data. The
 * one-line descriptions are this project's own and live in command-notes.txt.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const docs = process.argv[2];
if (!docs) throw new Error("Pass the path to a checkout of the Redis docs");
const data = JSON.parse(readFileSync(join(docs, "data/commands.json"), "utf8"));
const notes = new Map(readFileSync("scripts/command-notes.txt", "utf8").trim().split("\n").map((l) => l.split("|")));
const GROUPS = { generic: "Keys", string: "Strings", bitmap: "Bitmaps", hash: "Hashes", list: "Lists", set: "Sets", "sorted-set": "Sorted sets", stream: "Streams", array: "Arrays", geo: "Geospatial", hyperloglog: "HyperLogLog", json: "JSON", search: "Search", suggestion: "Search", vector_set: "Vector sets", timeseries: "Time series", bf: "Bloom and cuckoo", cf: "Bloom and cuckoo", cms: "Counting sketches", topk: "Counting sketches", tdigest: "Counting sketches", pubsub: "Pub/Sub", transactions: "Transactions", scripting: "Scripts and functions", connection: "Connections", cluster: "Cluster", server: "Server" };
/** `syntax_fmt` from the front matter, as one line without the command name. */
function syntax(md, name) {
  const m = /^syntax_fmt: ("[\s\S]*?[^\\]"|.*(?:\n {2,}\S.*)*)$/m.exec(md.slice(0, md.indexOf("\n---", 4)));
  if (!m) return "";
  let t = m[1];
  if (t.startsWith('"')) t = t.slice(1, -1).replace(/\\\n\s*/g, "").replace(/\\n/g, " ").replace(/\\_/g, " ").replace(/\\"/g, '"').replace(/\\(.)/g, "$1");
  t = t.replace(/^'|'$/g, "").replace(/\s+/g, " ").trim();
  return t.startsWith(name) ? t.slice(name.length).trim() : t;
}
const out = [];
const missing = [];
for (const [name, c] of Object.entries(data)) {
  const page = name.toLowerCase().replace(/ /g, "-");
  if (!existsSync(join(docs, "content/commands", `${page}.md`)) || name.endsWith(" HELP") || Object.keys(data).some((o) => o.startsWith(`${name} `))) continue;
  if (!notes.has(name)) { missing.push(name); continue; }
  const md = readFileSync(join(docs, "content/commands", `${page}.md`), "utf8");
  const since = c.since ?? /^since: ['"]?([\d.]+)/m.exec(md)?.[1] ?? "";
  // "O(log(N)) for each item" keeps only the expressions, so a long explanation stays in the docs.
  const cx = [];
  for (let s = c.complexity ?? "", i; (i = s.indexOf("O(")) !== -1; ) {
    let d = 0, j = i + 1;
    do { d += s[j] === "(" ? 1 : s[j] === ")" ? -1 : 0; j++; } while (d && j < s.length);
    if (!cx.includes(s.slice(i, j))) cx.push(s.slice(i, j));
    s = s.slice(j);
  }
  out.push({ n: name, g: GROUPS[c.group] ?? GROUPS[/^group: (\S+)/m.exec(md)?.[1]] ?? "Other", s: notes.get(name), a: syntax(md, name), v: since, m: c.module ?? (/\./.test(name) ? "module" : undefined), c: cx.slice(0, 2).join(" or "), d: c.deprecated_since ? (c.replaced_by ?? "").replace(/`/g, "") || true : undefined, p: page });
}
for (const n of notes.keys()) if (!data[n]) missing.push(`${n} (not in the docs)`);
if (missing.length) { console.error("Fix command-notes.txt:\n  " + missing.join("\n  ")); process.exit(1); }
const order = [...new Set(Object.values(GROUPS))];
out.sort((a, b) => order.indexOf(a.g) - order.indexOf(b.g) || (a.n < b.n ? -1 : 1));
writeFileSync("src/data/reference/commands.json", JSON.stringify(out).replaceAll('},{', '},\n{') + "\n");
console.log(`${out.length} commands`);
