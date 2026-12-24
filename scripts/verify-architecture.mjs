#!/usr/bin/env node
/**
 * Proves that the architecture explorer rests on the official documentation and on the source code.
 *   REDIS_DOCS  checkout of github.com/redis/docs
 *   REDIS_SRC   checkout of github.com/redis/redis at the baseline tag
 * For every source: the page or file exists, and the copied words stand in it. The section or line where they stand becomes the link.
 * For every setting: the default comes from config.c, and the file redis.conf names the setting.
 * For every topic that the documentation leaves open: its words turn up only on the pages that we have read and listed.
 * With --write it saves the links and defaults to src/data/architecture/sources.generated.json. Without it, it compares.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findSymbol } from "./lib/symbols.mjs";

const { REDIS_DOCS: docs, REDIS_SRC: code } = process.env;
if (!docs || !code) throw new Error("Set REDIS_DOCS and REDIS_SRC");
const OUT = "src/data/architecture/sources.generated.json", write = process.argv.includes("--write"), errors = [];
const { PARTS, LINKS, FLOWS, GAPS, VIEWS, everyFact } = await import("../src/data/architecture/index.ts");
const version = /REDIS_VERSION "(.+)"/.exec(readFileSync(join(code, "src/version.h"), "utf8"))[1];

const plain = (s) => s.replace(/\{\{<(?:[^>"]|"[^"]*")*>\}\}/g, " ").replace(/!?\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)/g, "$1").replace(/<\/?[a-z][^<>\n]{0,300}>/gi, " ").replace(/[`*\\]/g, "").replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, "$1$2").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").replace(/ ([.,)])/g, "$1").toLowerCase().trim();
const slug = (h) => h.match(/\{#([\w-]+)\}/)?.[1] ?? h.replace(/\{.*\}\s*$/, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "").trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");

/* The documentation. A page is found by the end of its path. */
const root = join(docs, "content");
const files = readdirSync(root, { recursive: true }).filter((x) => x.endsWith(".md"));
const pages = new Map();
function page(name) {
  if (pages.has(name)) return pages.get(name);
  const hits = files.filter((x) => ["", "/_index", "/index"].some((e) => `/${x}` === `/${name}${e}.md` || x.endsWith(`/${name}${e}.md`))).filter((x) => !/^(operate\/(rs|rc|kubernetes|stack)|embeds|integrate)\//.test(x)).sort((a, b) => a.length - b.length);
  if (!hits.length) return pages.set(name, null).get(name);
  const text = readFileSync(join(root, hits[0]), "utf8"), title = /^(?:linkTitle|title):\s*(.*)$/m.exec(text.replace(/^linkTitle:.*$/m, ""))[1].replace(/^["']|["']$/g, "");
  const lines = text.replace(/^---\n[\s\S]*?\n---\n/, "").split("\n"), heads = [{ at: 0, name: "", anchor: "" }];
  let fence = false;
  lines.forEach((l, i) => {
    if (/^\s*```/.test(l)) fence = !fence;
    const m = !fence && /^#{1,6}\s+(.*)/.exec(l);
    if (m) heads.push({ at: i, name: m[1].replace(/\s*\{#.*\}\s*$/, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*]/g, ""), anchor: slug(m[1]) });
    else if (!fence && /^(-{4,}|={4,})\s*$/.test(l) && lines[i - 1]?.trim() && !lines[i - 1].startsWith("|")) heads.push({ at: i - 1, name: lines[i - 1].trim(), anchor: slug(lines[i - 1]) });
  });
  const sections = heads.map((h, i) => ({ ...h, text: plain(lines.slice(h.at, heads[i + 1]?.at ?? lines.length).join("\n")) }));
  const path = hits[0].replace(/(\/_index|\/index)?\.md$/, "");
  return pages.set(name, { title, url: `https://redis.io/docs/latest/${path}/`, sections, all: sections.map((s) => s.text).join(" ") }).get(name);
}

/* The source code: one long text without comment signs, and the line that each character came from. */
const sources = new Map();
function source(path) {
  if (sources.has(path)) return sources.get(path);
  const file = join(code, path);
  if (!existsSync(file)) return sources.set(path, null).get(path);
  let text = "";
  const at = [];
  readFileSync(file, "utf8").split("\n").forEach((l, i) => {
    const t = l.replace(/^\s*(\/\*+|\*\/|\*|\/\/|#(?!define|if|end))\s?/, "").replace(/\*\/\s*$/, "").replace(/\s+/g, " ").trim().toLowerCase();
    if (!t) return;
    text += `${t} `;
    while (at.length < text.length) at.push(i + 1);
  });
  return sources.set(path, { text, at }).get(path);
}
const out = {};
function look(src) {
  if (out[src]) return;
  const cut = src.indexOf(": "), where = src.slice(0, cut), quote = src.slice(cut + 2);
  if (cut < 0) return errors.push(`no words: ${src}`);
  const words = quote.trim().split(/\s+/).length;
  if (words > 32) errors.push(`too many words: ${src}`);
  if (quote.trim().length < 12 || (words < 3 && !/[(_[;#"{]/.test(quote))) errors.push(`too few words: ${src}`);
  const c = /^([\w/.-]+\.(?:c|h|conf|md))(?: ([\w ]+))?$/.exec(where);
  if (c) {
    const [, name, symbol] = c, path = name.includes("/") || !/[.][ch]$/.test(name) ? name : `src/${name}`, s = source(path);
    if (!s) return errors.push(`no file ${path}: ${src}`);
    const near = symbol ? findSymbol(code, name, symbol) : 0;
    if (near === -1) errors.push(`no ${symbol} in ${name}`);
    const want = quote.replace(/\s+/g, " ").toLowerCase(), hits = [];
    for (let i = s.text.indexOf(want); i >= 0; i = s.text.indexOf(want, i + 1)) hits.push(s.at[i]);
    if (!hits.length) return errors.push(`not in ${name}: ${quote}`);
    const line = hits.sort((a, b) => Math.abs(a - near) - Math.abs(b - near))[0];
    if (symbol && Math.abs(line - near) > 400) errors.push(`${name} ${symbol} is in line ${near}, but the words stand in line ${line}: ${quote}`);
    out[src] = { t: name, ...(symbol && { s: symbol }), u: `https://github.com/redis/redis/blob/${version}/${path}#L${line}` };
  } else {
    const p = page(where);
    if (!p) return errors.push(`no page ${where}`);
    const want = plain(quote), s = p.sections.find((x) => x.text.includes(want));
    if (!s) return errors.push(`not on the page ${where}: ${quote}`);
    out[src] = { t: p.title, ...(s.name && { s: s.name }), u: p.url + (s.anchor && `#${s.anchor}`) };
  }
}
for (const x of [...everyFact(), ...LINKS]) x.src.forEach(look);

/* The settings and their defaults. */
const config = readFileSync(join(code, "src/config.c"), "utf8").replace(/\\\n/g, " "), conf = readFileSync(join(code, "redis.conf"), "utf8"), sentinel = readFileSync(join(code, "sentinel.conf"), "utf8");
const header = ["server", "sparsearray", "cluster"].map((x) => readFileSync(join(code, `src/${x}.h`), "utf8")).join("\n");
const enums = Object.fromEntries([...config.matchAll(/configEnum (\w+)\[\] = \{([\s\S]*?)\n\};/g)].map((m) => [m[1], [...m[2].matchAll(/\{"([^"]+)",\s*([^}]+)\}/g)].map((e) => [e[2].trim(), e[1]])]));
const sum = (v) => (/^[\d\s()*+<LUlu-]+$/.test(v) ? Number(eval(v.replace(/[LUlu]/g, ""))) : NaN);
const size = (n) => { for (const [u, k] of [["gb", 2 ** 30], ["mb", 2 ** 20], ["kb", 1024]]) if (n && n % k === 0) return `${n / k}${u}`; return String(n); };
function byCode(name) {
  const m = new RegExp(`create(\\w+?)Config\\("${name}",\\s*(?:NULL|"[^"]*"),\\s*([\\s\\S]*?)\\),?(?:\\s*/\\*.*)?\\n`).exec(config);
  if (!m) return;
  const a = m[2].split(/,(?![^(]*\))/).map((x) => x.trim());
  if (m[1] === "Bool") return a[2] === "1" ? "yes" : "no";
  if (m[1] === "String" || m[1] === "SDS") return /^"(.*)"$/.exec(a[3])?.[1] ?? "empty";
  if (m[1] === "Enum" || m[1] === "BitfieldEnum") return enums[a[1]]?.find((e) => e[0] === a[3])?.[1];
  const n = sum(new RegExp(`#define ${a[4]}\\s+(\\S+)`).exec(header)?.[1] ?? a[4]);
  return Number.isNaN(n) ? undefined : /MEMORY_CONFIG/.test(m[2]) ? size(n) : String(n);
}
const settings = {};
for (const [name, , said] of PARTS.flatMap((p) => p.settings ?? [])) {
  const own = name.startsWith("sentinel "), text = own ? sentinel : conf;
  const line = text.split("\n").findIndex((l) => new RegExp(own ? `^#? ?sentinel ${name.slice(9)}\\b` : `^(# ?)?${name}( |$)`).test(l)) + 1;
  const value = said ?? byCode(name);
  if (!line) errors.push(`setting ${name}: not in the settings file`);
  if (value === undefined) errors.push(`setting ${name}: no default found in config.c`);
  settings[name] = { v: value, u: `https://github.com/redis/redis/blob/${version}/${own ? "sentinel" : "redis"}.conf#L${line}` };
}

/* What the documentation leaves open. */
const texts = files.filter((x) => /^(develop|operate\/oss_and_stack|commands)\//.test(x) && !/release-notes|\/(rs|rc)\/|^develop\/(ai|clients|use-cases|tools)\//.test(x)).map((x) => [x.replace(/\.md$/, ""), plain(readFileSync(join(root, x), "utf8"))]);
for (const g of GAPS) {
  const hits = texts.filter(([, t]) => g.searched.some((w) => new RegExp(w, "i").test(t))).map(([x]) => x);
  for (const h of hits) if (!g.seen.includes(h)) errors.push(`open topic ${g.id}: read ${h}, it may explain this`);
  for (const s of g.seen) if (!hits.includes(s)) errors.push(`open topic ${g.id}: ${s} doesn't have these words any more`);
}

const commit = execFileSync("git", ["-C", docs, "rev-parse", "HEAD"]).toString().trim(), date = execFileSync("git", ["-C", docs, "log", "-1", "--format=%cs"]).toString().trim();
const rows = (o) => `{\n${Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n}`;
const data = `{ "version": "${version}", "docs": ${JSON.stringify({ commit, date, pages: texts.length })},\n"settings": ${rows(settings)},\n"sources": ${rows(out)} }\n`;
if (write && !errors.length) writeFileSync(OUT, data);
else if (!write && (!statSync(OUT, { throwIfNoEntry: false }) || readFileSync(OUT, "utf8") !== data)) errors.push(`${OUT} is out of date: run it again with --write`);
for (const e of errors) console.log(e);
const facts = everyFact(), n = (k) => facts.filter((x) => x.kind === k).length;
console.log(`${VIEWS.length} views, ${PARTS.length} components, ${LINKS.length} connections, ${FLOWS.length} questions with ${FLOWS.reduce((a, x) => a + x.steps.length, 0)} steps.`);
console.log(`${facts.length} statements: ${n("documented")} documented, ${n("code")} from the source code, ${n("simplified")} simplified. ${Object.keys(out).length} quoted places, ${Object.keys(settings).length} settings, ${GAPS.length} open topics searched in ${texts.length} pages.`);
console.log(`${errors.length} errors. Redis ${version}, documentation of ${date}.`);
process.exit(errors.length ? 1 : 0);
