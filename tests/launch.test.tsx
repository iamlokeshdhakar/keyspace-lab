/** What search engines, shared links and AI tools read, all made from one address in src/site.ts. */
import { render } from "@testing-library/react";
import { existsSync, globSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { structured } from "@/components/Facts";
import { Shell } from "@/components/Shell";
import { Title } from "@/components/brand";
import { ART_NAMES } from "@/components/Art";
import { LABS } from "@/data/labs";
import { MODULES, READY_LESSONS } from "@/data/curriculum";
import { LAB_TITLES, LESSON_TITLES, MODULE_TITLES, PAGE_TITLES } from "@/data/titles";
import NotFound from "@/app/not-found";
import manifest from "@/app/manifest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { lessonById } from "@/lib/content";
import { llms } from "@/lib/llms";
import { meta } from "@/lib/meta";
import { moved } from "@/lib/moved";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { origin, reportsLink } from "@/lib/origin";
import { allPages, brief, pictureOf } from "@/lib/pages";
import { SITE } from "@/site";

const pages = allPages();
const at = origin();

describe("the address of the site", () => {
  it("is the root of a public site with https, and a wrong one stops the build", () => {
    expect(origin("https://example.com/")).toBe("https://example.com");
    for (const wrong of ["", "example.com", "http://example.com", "https://example.com/lab", "https://example.com/?a=1", "https://localhost", "https://a@example.com"]) expect(() => origin(wrong), wrong).toThrow(/src\/site\.ts/);
  });
  it("stands in one file only", () => {
    const host = new URL(SITE.url).hostname;
    const files = globSync("{src,scripts}/**/*.{ts,tsx,mjs,css}").map((f) => f.replaceAll("\\", "/"));
    expect(files.filter((f) => readFileSync(f, "utf8").includes(host))).toEqual(["src/site.ts"]);
  });
});

describe("titles and descriptions", () => {
  it("exist for every page of the site", () => {
    const files = globSync("src/app/**/page.tsx").map((f) => f.replaceAll("\\", "/").slice("src/app".length, -"/page.tsx".length) || "/");
    expect(files.filter((f) => !f.includes("[") && f !== "/opening").sort()).toEqual(pages.filter((p) => p.kind === "home" || p.kind === "page").map((p) => p.path).sort());
    expect(pages).toHaveLength(Object.keys(PAGE_TITLES).length + MODULES.length + READY_LESSONS.length + LABS.length);
    expect(Object.keys(MODULE_TITLES)).toEqual(MODULES.map((m) => m.slug));
    expect(Object.keys(LAB_TITLES).sort()).toEqual(LABS.map((l) => l.id).sort());
    expect(Object.keys(LESSON_TITLES).filter((id) => !lessonById(id))).toEqual([]);
    for (const f of globSync("src/app/**/page.tsx").filter((x) => !x.includes("opening"))) expect(readFileSync(f, "utf8"), f).toMatch(/meta\([\s\S]*<(Facts path|ProjectPage id)=/);
  });
  it("name Redis, are short enough, and appear only once", () => {
    for (const p of pages) {
      expect(p.title, p.path).toMatch(/Redis|redis-/);
      expect(p.title.length, p.title).toBeLessThanOrEqual(52);
      expect(p.description.length, p.path).toBeGreaterThan(50);
      expect(p.description.length, p.path).toBeLessThanOrEqual(160);
      expect(`${p.title} ${p.description}`, p.path).not.toMatch(/[`*]|\[\[|undefined|[\u2013\u2014]/);
      expect(ART_NAMES).toContain(p.art);
    }
    for (const k of ["title", "description", "path"] as const) expect(new Set(pages.map((p) => p[k])).size, k).toBe(pages.length);
  });
  it("name only commands that the lesson is about", () => {
    for (const [id, title] of Object.entries(LESSON_TITLES)) {
      const lesson = JSON.stringify(lessonById(id));
      for (const [word] of title.matchAll(/\b[A-Z]{3,}(\.[A-Z]+)?\b/g)) if (word !== "RDB" && word !== "CPU") expect(lesson.includes(word), `${id}: ${word}`).toBe(true);
    }
  });
  it("are made of whole sentences", () => {
    expect(brief("One is short. Two is also short. " + "Three is long ".repeat(12))).toBe("One is short. Two is also short. " + "Three is long ".repeat(12).trim());
    expect(brief(`${"a".repeat(90)}. ${"B".repeat(90)}.`)).toBe(`${"a".repeat(90)}.`);
  });
});

describe("the tags of a page", () => {
  it("carry its own full address and its own picture", () => {
    const m = meta("/learn/what-is-redis");
    expect(m.alternates?.canonical).toBe(`${at}/learn/what-is-redis`);
    expect(m.title).toEqual({ absolute: "What is Redis? | Keyspace Lab" });
    expect(m.openGraph).toMatchObject({ url: `${at}/learn/what-is-redis`, images: [{ url: `${at}/share/learn/what-is-redis.png`, width: 1200, height: 630 }] });
    expect(new Set(pages.map((p) => pictureOf(p.path))).size).toBe(pages.length);
  });
  it("keep only the reader's own progress out of search engines", () => {
    expect(pages.filter((p) => p.hidden).map((p) => p.path)).toEqual(["/progress"]);
    expect(meta("/progress").robots).toMatchObject({ index: false });
    expect(meta("/learn").robots).toMatchObject({ index: true });
  });
  it("tell machines the name of the site and the way to the page, and claim nothing nobody stated", () => {
    const home = structured("/")["@graph"];
    expect(home[0]).toMatchObject({ "@type": "WebSite", name: "Keyspace Lab", url: `${at}/` });
    const lesson = structured("/learn/strings-sds")["@graph"];
    expect(lesson.at(-1)).toMatchObject({ "@type": "BreadcrumbList", itemListElement: [{ name: "Keyspace Lab" }, { name: "Path" }, { name: "Strings", item: `${at}/modules/strings` }, { position: 4 }] });
    for (const p of pages) expect(JSON.stringify(structured(p.path))).not.toMatch(/"(author|publisher|creator|aggregateRating|offers|datePublished)"/);
  });
});

describe("the files at the top of the site", () => {
  const open = pages.filter((p) => !p.hidden).map((p) => at + p.path);
  it("robots.txt lets everybody in and names the sitemap", () => expect(robots()).toEqual({ rules: { userAgent: "*", allow: "/" }, sitemap: `${at}/sitemap.xml` }));
  it("sitemap.xml lists every page once", () => expect(sitemap().map((x) => x.url)).toEqual(open));
  it("llms.txt says what the site is and lists every page once", () => {
    const text = llms();
    expect(text).toMatch(/^# Keyspace Lab\n\n> A free Redis course.+\n/);
    expect([...text.matchAll(/^- \[[^\]]+\]\(([^)]+)\)/gm)].map((m) => m[1]).sort()).toEqual(open.filter((u) => u !== `${at}/`).sort());
  });
  it("the icons exist", () => {
    for (const i of manifest().icons!) expect(existsSync(`public${i.src}`)).toBe(true);
    for (const f of ["favicon.ico", "icon.svg", "apple-icon.png"]) expect(existsSync(`src/app/${f}`)).toBe(true);
  });
});

describe("the foot and the page for a wrong address", () => {
  it("has no link for mistakes until somebody chooses where they go", () => {
    expect(reportsLink("")).toBeUndefined();
    expect(reportsLink("https://example.com/report")).toBe("https://example.com/report");
    expect(reportsLink("a@example.com")).toBe("mailto:a@example.com?subject=Mistake%20on%20Keyspace%20Lab");
    expect(() => reportsLink("example")).toThrow(/reports/);
    render(<Shell>x</Shell>);
    expect(document.querySelector("footer")!.textContent!.includes("Report a mistake")).toBe(SITE.reports !== "");
    expect(document.querySelector('footer a[href="/about#your-data"]')).not.toBeNull();
  });
  it("leads somewhere useful from a wrong address", () => {
    render(<NotFound />);
    const inside = [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")!);
    expect(inside).toContain("/learn");
    expect(inside.filter((h) => !pages.some((p) => p.path === h))).toEqual([]);
  });
});

describe("the old names of the site", () => {
  it("lead every address to the same one on the new domain, for good", () => {
    expect(moved("https://new.example", ["old.example.app"])).toEqual([{ source: "/:path*", has: [{ type: "host", value: "old\\.example\\.app" }], destination: "https://new.example/:path*", permanent: true }]);
    expect(moved("https://old.example.app", ["old.example.app"])).toEqual([]);
    expect(SITE.before).not.toContain(new URL(SITE.url).host);
    for (const name of SITE.before) expect(name).toMatch(/^[a-z0-9.-]+$/);
  });
});
describe("the countdown and search engines", () => {
  const ask = (path: string) => proxy(new NextRequest(`https://site.example${path}`, { headers: { host: "site.example" } })).headers;
  it("names the main address at home, and keeps every other address out of the results", () => {
    vi.useFakeTimers({ now: Date.parse(SITE.opens) - 60_000, toFake: ["Date"] });
    expect(ask("/").get("link")).toBe(`<${SITE.url}/>; rel="canonical"`);
    expect(ask("/").get("x-robots-tag")).toBeNull();
    expect(ask("/learn/json").get("link")).toBeNull();
    expect(ask("/learn/json").get("x-robots-tag")).toBe("noindex");
    vi.useRealTimers();
  });
});
describe("headings", () => {
  it("say Redis on every overview page, and keep their two sentences apart", () => {
    render(<Title text="Redis labs" light="Break things on purpose" />);
    expect(document.body.textContent).toBe("Redis labs. Break things on purpose.");
  });
});
