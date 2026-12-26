/** Texts that a slider or a button makes: "1 server" and not "1 servers", commas in long numbers, and no broken values. */
import { globSync, readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { lessonContext, READY_LESSONS } from "@/data/curriculum";
import { LABS } from "@/data/labs";
import { Lab } from "@/labs/registry";
import { lessonById } from "@/lib/content";
import { proof } from "@/lib/meta";
import { resumeAt } from "@/lib/resume";
import { toSteps } from "@/lib/steps";
import { grouped, plural } from "@/lib/words";
import { RateLimiterScreen } from "@/screens/RateLimiter";
import { flowReducer, flowStart, priceAt } from "@/sims/arch";
import { BusyCacheScreen } from "@/screens/projects/BusyCache";
import { CorrectCacheScreen } from "@/screens/projects/CorrectCache";
import { GlobalLimiterScreen } from "@/screens/projects/GlobalLimiter";
import { JobQueueScreen } from "@/screens/projects/JobQueue";
import { LeaderboardScreen } from "@/screens/projects/Leaderboard";
import { LocksScreen } from "@/screens/projects/Locks";
import { NotificationsScreen } from "@/screens/projects/Notifications";
import { OnlineScreen } from "@/screens/projects/Online";
import { ServiceMessagesScreen } from "@/screens/projects/ServiceMessages";
import { SessionsScreen } from "@/screens/projects/Sessions";
import { ShortLinksScreen } from "@/screens/projects/ShortLinks";
import { VisitorCounterScreen } from "@/screens/projects/VisitorCounter";

const THINGS = "servers|workers|jobs|keys|requests|clients|connections|messages|members|changes|queries|orders|entries|copies|replicas|visits|users|hours|minutes|seconds|days|nodes|trips|alarms|rows|tries|points";
const ONE = new RegExp(`(?<![\\w.,:/-])1 (${THINGS})\\b`);
const BROKEN = /\bNaN\b|\bundefined\b|\bInfinity\b|\[object |(?<![\w-])-0(?![\d.])/;
/** The text of each block, and what a screen reader hears instead of a picture. */
const texts = () => [...[...document.querySelectorAll("p, li, td, th, h2, h3, h4, dd, dt, .stat, label")].map((e) => e.textContent ?? ""), ...[...document.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label")!)];
const wrong = () => texts().filter((t) => ONE.test(t) || BROKEN.test(t)).map((t) => t.slice(0, 160));
const sliders = () => [...document.querySelectorAll<HTMLInputElement>("input[type=range]")];

async function ends(ui: ReactNode) {
  cleanup();
  render(<>{ui}</>);
  await act(() => new Promise((r) => setTimeout(r, 20)));
  const found = wrong();
  for (const end of ["min", "max"] as const) {
    for (let i = 0; i < sliders().length; i++) {
      const s = sliders()[i]!;
      fireEvent.change(s, { target: { value: s[end] } });
      if (end === "min") found.push(...wrong());
    }
    found.push(...wrong());
  }
  return [...new Set(found)];
}

describe("texts with numbers", () => {
  it("say one server and two servers", () => {
    expect([plural(1, "server"), plural(2, "server"), plural(1, "query", "queries"), plural(1200, "query", "queries")]).toEqual(["1 server", "2 servers", "1 query", "1,200 queries"]);
  });
  it("have commas before a unit, and leave commands, IDs and years alone", () => {
    expect(grouped("2446 ms, 12000 bytes, 999 s")).toBe("2,446 ms, 12,000 bytes, 999 s");
    for (const t of ["SET lock a NX PX 2000", "1760000000000-0", "1 January 2027", "10.0.3.21:40112", "WAIT 1 1000. Then"]) expect(grouped(t)).toBe(t);
  });
  it("are right in every lab, with each slider at both ends", async () => {
    for (const l of LABS) for (const [v] of l.variants ?? [[undefined]]) expect(await ends(<Lab key={`${l.id} ${v}`} id={l.id} variant={v} alone />), `${l.id} ${v ?? ""}`).toEqual([]);
  }, 120000);
  it("are right in every project, with each slider at both ends", async () => {
    const all = { RateLimiterScreen, BusyCacheScreen, CorrectCacheScreen, GlobalLimiterScreen, JobQueueScreen, LeaderboardScreen, LocksScreen, NotificationsScreen, OnlineScreen, ServiceMessagesScreen, SessionsScreen, ShortLinksScreen, VisitorCounterScreen };
    for (const [name, Screen] of Object.entries(all)) expect(await ends(<Screen />), name).toEqual([]);
  }, 60000);
});

describe("links that name a module", () => {
  it("lead to a lesson of that module", () => {
    const off: string[] = [];
    for (const f of [...globSync("content/*.md"), ...globSync("src/{screens,labs,components,data}/**/*.{ts,tsx}")])
      for (const m of readFileSync(f, "utf8").matchAll(/\[[^\]]*module (\d+)[^\]]*\]\(\/learn\/([\w-]+)|href="\/learn\/([\w-]+)">[^<]*module (\d+)/gi)) if (lessonContext((m[2] ?? m[3])!)?.module.n !== Number(m[1] ?? m[4])) off.push(`${f}: ${m[0]}`);
    expect(off).toEqual([]);
    // The home page sends people who know Redis to the beginning of module 4.
    const id = /href="\/learn\/([\w-]+)">module 4</.exec(readFileSync("src/screens/Home.tsx", "utf8"))![1]!;
    expect(lessonContext(id)!.module.lessons[0]!.id).toBe(id);
  });
});

describe("the proof for search engines", () => {
  it("stands at the home address before the opening too", () => {
    expect(proof({ google: "abc", bing: "def" })).toEqual({ google: "abc", other: { "msvalidate.01": "def" } });
    expect(proof({ google: "", bing: "" })).toEqual({});
    expect(readFileSync("src/app/opening/page.tsx", "utf8")).toContain("verification: proof()");
  });
});

describe("the steps of a lesson", () => {
  it("never end on a heading, and never hold only a sentence that leads into the next step", () => {
    const off = READY_LESSONS.flatMap((l) => toSteps(lessonById(l.id)!).filter((s) => { const last = (s.after.at(-1) ?? s.show ?? s.before.at(-1)); return s.kind === "read" && last?.t === "p" && /^\*\*[^*]+\*\*$|:\**$/.test(last.text.trim()); }).map((s) => `${l.id}: ${s.title} ${s.part}`));
    expect(off).toEqual([]);
  });
  it("name the right lesson at the end: the order of the course", () => {
    // These six promised a later lesson.
    for (const [id, word] of [["strings-counters", /lists/], ["hashes-field-ttl", /what you can do/], ["sets-member-ttl", /how to use one/], ["zset-cost", /which type/], ["persistence-backups", /connections/]] as const) {
      const next = lessonById(id)!.sections.find((s) => s.kind === "next")!;
      expect(JSON.stringify(next), id).toMatch(word);
    }
  });
});

describe("the skip list beside the hash table", () => {
  it("has jumps over more than one player", async () => {
    cleanup();
    render(<Lab id="skiplist" variant="dual" alone />);
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(document.body.textContent).toMatch(/\+[34]/);
  });
});

describe("Continue", () => {
  it("leads to an open lesson, never to a finished one", () => {
    const [a, b, c] = READY_LESSONS.map((l) => l.id!);
    expect(resumeAt({ last: null, done: {} })!.id).toBe(a);
    expect(resumeAt({ last: b!, done: {} })!.id).toBe(b);
    expect(resumeAt({ last: b!, done: { [b!]: 1 } })!.id).toBe(c);
    const end = READY_LESSONS.at(-1)!.id!;
    expect(resumeAt({ last: end, done: { [end]: 1 } })!.id).toBe(a);
    expect(resumeAt({ last: end, done: Object.fromEntries(READY_LESSONS.map((l) => [l.id, 1])) })).toBeNull();
  });
});

describe("the words of a lesson", () => {
  it("all stand in its text", () => {
    const terms = JSON.parse(readFileSync("src/data/glossary.generated.json", "utf8")) as { term: string; also: string[] }[];
    const off: string[] = [];
    for (const f of globSync("content/[0-9]*.md")) {
      const [head = "", ...rest] = readFileSync(f, "utf8").split("\n---\n");
      const text = (head.split("concepts:")[0]! + rest.join("\n").split("\n## refs")[0]!).toLowerCase().replace(/[`*]/g, "");
      for (const [, w] of (`${head}\n`.split("concepts:")[1] ?? "").matchAll(/^- (.*)$/gm)) {
        const names = [w!, ...terms.filter((t) => [t.term, ...t.also].some((x) => x.toLowerCase() === w!.toLowerCase())).flatMap((t) => [t.term, ...t.also])].map((x) => x.toLowerCase().replace(/(s|y)$/, ""));
        if (!names.some((n) => text.includes(n) || text.includes(n.replace(/-/g, " ")))) off.push(`${f}: ${w}`);
      }
    }
    expect(off).toEqual([]);
  });
});

describe("a store in the lab with one request", () => {
  it("changes at the step that brings the change", () => {
    let s = flowReducer(flowStart("cache"), { type: "read" });
    expect(priceAt(s, "redis")).toBeNull();
    while (!s.legs[s.at]!.payload.startsWith("SET")) s = flowReducer(s, { type: "next" });
    expect(priceAt(s, "redis")).toBe(20);
  });
});
