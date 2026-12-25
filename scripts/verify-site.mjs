/**
 * Checks the finished pages: titles, descriptions, addresses, pictures of shared links, structured data, links and anchors, and the files
 * robots.txt, sitemap.xml and llms.txt. Run it after "npm run build".
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { JSDOM } from "jsdom";

const OUT = path.resolve(import.meta.dirname, "../.next/server/app");
if (!existsSync(OUT)) {
  console.error('There are no finished pages yet. Run "npm run build" first.');
  process.exit(1);
}
const at = readFileSync(path.resolve(import.meta.dirname, "../src/site.ts"), "utf8").match(/^\s*url: "([^"]+)"/m)[1].replace(/\/$/, "");
const pages = new Map();
for (const f of readdirSync(OUT, { recursive: true }).map((x) => x.replaceAll("\\", "/"))) {
  // The countdown before the opening is no page of the site.
  if (!f.endsWith(".html") || /(^|\/)_/.test(f) || f === "opening.html") continue;
  const doc = new JSDOM(readFileSync(path.join(OUT, f), "utf8")).window.document;
  pages.set(f === "index.html" ? "/" : `/${f.slice(0, -5)}`, { doc, ids: new Set([...doc.querySelectorAll("[id]")].map((e) => e.id)) });
}
const problems = [];
const bad = (page, what) => problems.push(`${page}  ${what}`);
/** A file as the server sends it. */
const has = (f) => existsSync(path.join(OUT, `${f}.body`)) || existsSync(path.resolve(import.meta.dirname, `../public/${f}`));
const body = (f) => (has(f) ? readFileSync(path.join(OUT, `${f}.body`), "utf8") : (bad(`/${f}`, "is missing"), ""));
const text = (e) => (e?.textContent ?? "").replace(/\s+/g, " ").trim();

const seen = { title: new Map(), description: new Map() };
const open = [];
const linked = new Set();
for (const [url, { doc }] of pages) {
  const tag = (n) => doc.querySelector(`meta[name="${n}"], meta[property="${n}"]`)?.getAttribute("content") ?? "";
  const hidden = /noindex/.test(tag("robots"));
  if (!hidden) open.push(url);
  for (const [k, v] of [["title", doc.title], ["description", tag("description")]]) {
    if (v.length < 20) bad(url, `no ${k}`);
    if (/[`*]|\[\[|undefined/.test(v)) bad(url, `${k} contains marks: ${v}`);
    if (seen[k].has(v)) bad(url, `same ${k} as ${seen[k].get(v)}`);
    seen[k].set(v, url);
  }
  if (!/Redis/i.test(doc.title)) bad(url, `title does not say Redis: ${doc.title}`);
  if (doc.title.length > 60) bad(url, `title is long: ${doc.title.length}`);
  if (tag("description").length > 160) bad(url, `description is long: ${tag("description").length}`);
  if (doc.querySelectorAll("h1").length !== 1) bad(url, `${doc.querySelectorAll("h1").length} main headings`);
  const heads = [...doc.querySelectorAll("h1, h2, h3, h4, h5, h6")];
  heads.forEach((h, i) => {
    if (!i && h.tagName !== "H1") bad(url, `the first heading is not the main one: ${text(h)}`);
    if (i && Number(h.tagName[1]) > Number(heads[i - 1].tagName[1]) + 1) bad(url, `heading jumps to ${h.tagName}: ${text(h)}`);
    if (/[a-z][.?!][A-Z]/.test(text(h))) bad(url, `two sentences of a heading stick together: ${text(h)}`);
  });
  if (!hidden && text(doc.querySelector("main")).split(" ").length < 60) bad(url, "hardly any text without scripts");
  if (doc.querySelectorAll('link[rel="canonical"]').length !== 1 || new URL(doc.querySelector('link[rel="canonical"]').href).href !== new URL(at + url).href) bad(url, "wrong canonical address");
  if (new URL(tag("og:url")).href !== new URL(at + url).href) bad(url, `og:url is ${tag("og:url")}`);
  const image = tag("og:image");
  if (!image.startsWith(`${at}/share/`) || !has(image.slice(at.length + 1))) bad(url, `picture is missing: ${image}`);
  for (const n of ["og:title", "og:description", "og:site_name", "twitter:card", "twitter:image"]) if (!tag(n)) bad(url, `no ${n}`);
  for (const r of ["icon", "apple-touch-icon", "manifest"]) if (!doc.querySelector(`link[rel~="${r}"]`)) bad(url, `no ${r}`);
  const facts = [...doc.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent));
  if (facts.length !== 1) bad(url, `${facts.length} blocks of structured data`);
  else {
    const way = facts[0]["@graph"].find((x) => x["@type"] === "BreadcrumbList")?.itemListElement ?? [];
    if (url !== "/" && way.length < 2) bad(url, "no way to the page");
    for (const s of way) if (!pages.has(s.item.slice(at.length))) bad(url, `the way names a page that does not exist: ${s.item}`);
  }
  for (const a of doc.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href");
    if (/^(https?:|mailto:)/.test(href)) continue;
    const u = new URL(href, at + url);
    const target = pages.get(u.pathname);
    if (!target) bad(url, `broken link: ${href}`);
    // The steps of a lesson are drawn by its script, so their anchors are not in the finished page.
    else if (u.hash && !u.pathname.startsWith("/learn/") && !target.ids.has(decodeURIComponent(u.hash.slice(1)))) bad(url, `broken anchor: ${href}`);
    if (u.pathname !== url && a.closest("main")) linked.add(u.pathname);
  }
}
for (const u of open) if (u !== "/" && !linked.has(u)) bad(u, "no other page links here from its text");

const same = (name, list) => {
  for (const u of open) if (list.filter((x) => x === at + u).length !== 1) bad(name, `should list ${u} once`);
  if (list.length !== open.length) bad(name, `lists ${list.length} pages, and ${open.length} are open to search engines`);
};
same("/sitemap.xml", [...body("sitemap.xml").matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => (m[1] === at ? `${at}/` : m[1])));
same("/llms.txt", [`${at}/`, ...[...body("llms.txt").matchAll(/^- \[[^\]]+\]\(([^)]+)\)/gm)].map((m) => m[1])]);
if (!body("robots.txt").includes(`Sitemap: ${at}/sitemap.xml`)) bad("/robots.txt", "does not name the sitemap");
for (const i of JSON.parse(body("manifest.webmanifest") || '{"icons":[]}').icons) if (!has(i.src.slice(1))) bad("/manifest.webmanifest", `icon is missing: ${i.src}`);

for (const p of problems.slice(0, 60)) console.log(p);
console.log(`${pages.size} pages for ${at}, ${open.length} open to search engines, ${problems.length} problems.`);
process.exit(problems.length ? 1 : 0);
