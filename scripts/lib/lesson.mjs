/** The lesson format, shared by build-content.mjs and check-lesson.mjs. It is described in docs/AUTHORING.md. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const KINDS = ["problem", "concept", "example", "visual", "internals", "experiment", "application", "performance", "check", "challenge", "next"];
const ids = (dir, re) => new Set(readdirSync(dir).filter((f) => f.endsWith(".ts")).flatMap((f) => [...readFileSync(join(dir, f), "utf8").matchAll(re)].map((m) => m[1])));
/** Every lab, challenge and walkthrough a lesson may point at. */
export const known = () => ({
  labs: ids("src/data/labs", /\bid: "([\w-]+)"/g),
  challenges: ids("src/data/challenges", /^    id: "([\w-]+)"/gm),
  walks: new Set(existsSync("content/walkthroughs") ? readdirSync("content/walkthroughs").filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)) : []),
});

/** content/glossary/*.md: "## Group", then "Term, other name | what it means | example" lines. */
export function parseGlossary(errors, dir = "content/glossary") {
  const terms = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".md")).sort()) {
    let group = "";
    for (const l of readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n").split("\n")) {
      if (l.startsWith("## ")) group = l.slice(3).trim();
      else if (l.includes(" | ")) {
        const [names, def, ex] = l.split(" | ").map((x) => x.trim());
        const [term, ...also] = names.split(", ");
        terms.push({ id: slug(term), term, also, def, ...(ex ? { ex } : {}), group });
      } else if (l.trim() && !l.startsWith("<!--")) errors.push(`${f}: bad glossary line: ${l}`);
    }
  }
  const seen = new Map();
  for (const t of terms) for (const n of [t.term, ...t.also]) if (seen.has(n.toLowerCase())) errors.push(`glossary: "${n}" is there twice`);
    else seen.set(n.toLowerCase(), t.id);
  return { terms, find: (n) => seen.get(n.toLowerCase()) };
}
export const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function parseLesson(file, text0, ctx) {
  const fail0 = (m) => ctx.errors.push(`${file}: ${m}`);
  // [[term]] and [[shown words|term]] become a word the reader can press to see what it means.
  const raw = text0.replace(/\r\n/g, "\n").replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (all, shown, term) => {
    const id = ctx.glossary.find(term ?? shown);
    if (!id) fail0(`not in the glossary: ${term ?? shown}`);
    return `[${shown}](#term-${id})`;
  });
  const id = file.replace(/^\d+-/, "").replace(/\.md$/, "");
  const fail = (m) => ctx.errors.push(`${file}: ${m}`);
  const [, front, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw) ?? [];
  if (!front) return fail("missing front matter");
  const meta = { objectives: [], concepts: [] };
  let list = null;
  for (const l of front.split("\n")) {
    const item = /^- (.*)$/.exec(l);
    const kv = /^(\w+): ?(.*)$/.exec(l);
    if (item && list) meta[list].push(item[1]);
    else if (kv) {
      list = kv[2] === "" ? kv[1] : null;
      if (kv[2] !== "") meta[kv[1]] = kv[2].replace(/^"(.*)"$/, "$1");
    }
  }
  const sections = [];
  const refs = [];
  for (const chunk of body.split(/^## /m).slice(1)) {
    const nl = chunk.indexOf("\n");
    const head = chunk.slice(0, nl).trim();
    const text = chunk.slice(nl + 1).trim();
    if (head === "refs") {
      for (const l of text.split("\n")) {
        const s = /^- src: (\S+) (\S+)(?: \| (.*))?$/.exec(l);
        const d = /^- doc: (\S+) \| (.*)$/.exec(l);
        if (s) {
          const line = ctx.line(s[1], s[2]);
          if (!line) fail(`source symbol not indexed: ${s[1]} ${s[2]}`);
          const path = s[1].includes("/") || s[1].endsWith(".conf") ? s[1] : `src/${s[1]}`;
          refs.push({ kind: "src", file: path, symbol: s[2], line, note: s[3] ?? "", url: `https://github.com/redis/redis/blob/${ctx.version}/${path}#L${line}` });
        } else if (d) refs.push({ kind: "doc", url: d[1], note: d[2] });
        else fail(`bad reference: ${l}`);
      }
      continue;
    }
    const [, kind, title] = /^(\w+): (.*)$/.exec(head) ?? [];
    if (!KINDS.includes(kind)) fail(`unknown section "${head}"`);
    sections.push({ kind, title, blocks: blocks(text, fail, ctx) });
  }
  if (!refs.length) fail("no references");
  if (!meta.summary) fail("no summary");
  const concepts = meta.concepts.map((c) => {
    const t = ctx.glossary.find(c);
    if (!t) fail(`key term not in the glossary: ${c}`);
    return t;
  });
  return { id, title: meta.title, minutes: Number(meta.minutes), summary: meta.summary, objectives: meta.objectives, concepts, versions: meta.versions ?? null, sections, refs };
}

export function blocks(text, fail, ctx) {
  const out = [];
  const lines = text.split("\n");
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) i++;
    else if (l.startsWith("```")) {
      const lang = l.slice(3).trim();
      const buf = [];
      for (i++; i < lines.length && !lines[i].startsWith("```"); i++) buf.push(lines[i]);
      i++;
      out.push({ t: "code", lang, text: buf.join("\n") });
    } else if (l.startsWith(":::")) {
      const [, name, arg] = /^:::(\w+)\s*(.*)$/.exec(l) ?? [];
      if (name === "lab") {
        const [lab, ...opts] = arg.split(" ");
        if (!ctx.labs.has(lab)) fail(`unknown lab ${lab}`);
        if (lab === "source" && !ctx.walks.has(opts[0])) fail(`unknown walkthrough ${opts[0]}`);
        out.push({ t: "lab", id: lab, opts: opts.join(" ") });
        i++;
      } else if (name === "challenge") {
        if (!ctx.challenges.has(arg)) fail(`unknown challenge ${arg}`);
        out.push({ t: "challenge", id: arg });
        i++;
      } else {
        const buf = [];
        for (i++; i < lines.length && lines[i] !== ":::"; i++) buf.push(lines[i]);
        i++;
        if (name === "reveal") out.push({ t: "reveal", title: arg || "What you should see", blocks: blocks(buf.join("\n"), fail, ctx) });
        else if (name === "note") out.push({ t: "note", tone: arg || "note", text: buf.join(" ").trim() });
        else if (name === "quiz") out.push({ t: "quiz", questions: quiz(buf, fail) });
        else fail(`unknown block :::${name}`);
      }
    } else if (/^\|/.test(l)) {
      const rows = [];
      for (; i < lines.length && /^\|/.test(lines[i]); i++) rows.push(lines[i].split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim().replace(/\\\|/g, "|")));
      out.push({ t: "table", head: rows[0], rows: rows.slice(2) });
    } else if (/^(- |\d+\. )/.test(l)) {
      const ordered = /^\d/.test(l);
      // A list goes on with its own number after a code box in between.
      const start = Number.parseInt(l, 10);
      const items = [];
      for (; i < lines.length && /^(- |\d+\. |  )/.test(lines[i]); i++) {
        if (/^  /.test(lines[i])) items[items.length - 1] += " " + lines[i].trim();
        else items.push(lines[i].replace(/^(- |\d+\. )/, ""));
      }
      out.push({ t: ordered ? "ol" : "ul", ...(start > 1 && { start }), items });
    } else {
      const buf = [];
      for (; i < lines.length && lines[i].trim() && !/^(```|:::|\||- |\d+\. )/.test(lines[i]); i++) buf.push(lines[i].trim());
      out.push({ t: "p", text: buf.join(" ") });
    }
  }
  return out;
}

function quiz(lines, fail) {
  const qs = [];
  for (const l of lines) {
    if (l.startsWith("? ")) qs.push({ q: l.slice(2), options: [], why: "" });
    else if (/^- \[[ x]\] /.test(l)) qs[qs.length - 1].options.push({ text: l.slice(6), ok: l[3] === "x" });
    else if (l.startsWith("> ")) qs[qs.length - 1].why = l.slice(2);
    else if (l.trim()) fail(`bad quiz line: ${l}`);
  }
  for (const q of qs) if (q.options.filter((o) => o.ok).length !== 1 || !q.why) fail(`question needs one right answer and an explanation: ${q.q}`);
  return qs;
}

