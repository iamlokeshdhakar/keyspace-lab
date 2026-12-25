import { PARTS } from "@/data/architecture/index.ts";
import { CHALLENGES } from "@/data/challenges";
import { isReady, levelOf, MODULES } from "@/data/curriculum";
import { LABS } from "@/data/labs";
import { labLook, moduleLook, type Hue } from "@/data/look";
import { LAB_TITLES, LESSON_TITLES, MODULE_TITLES, PAGE_TITLES } from "@/data/titles";
import { BASELINE } from "@/engine/redis";
import { content, lessonById } from "@/lib/content";
import { openingDay } from "@/lib/opening";
import { plain } from "@/lib/path";
import { SITE } from "@/site";

/** What the world outside sees of a page. Search results, shared links and their pictures, the sitemap, structured data and llms.txt all read it from here. */
export interface PageInfo {
  path: string;
  kind: "home" | "page" | "module" | "lesson" | "lab";
  /** The title in search results, without the name of the site. */
  title: string;
  description: string;
  /** Its short name, as in the way to the page. */
  name: string;
  /** The picture of a shared link: a small label, one or two sentences, a colour and a drawing. */
  label: string;
  heading: [string, string];
  hue: Hue;
  art: string;
  /** The way from the home page to this page, without the two ends. */
  above: { name: string; path: string }[];
  module?: number;
  audience?: string;
  teaches?: string[];
  /** Only for the reader: not in search engines, the sitemap or llms.txt. */
  hidden?: boolean;
}

/** For the lessons whose first sentences are too long for a search result, or don't say what the page is about when they stand alone. */
const ABOUT: Record<string, string> = {
  "run-a-server": "Install and start a real Redis server on Windows, macOS or Linux, one step at a time. Also how to stop it, and what to do when a step fails.",
  "aof-rewrite": "The Redis append-only file grows with every change. A rewrite makes a new, short one from the data in memory, and no change is lost on the way.",
  "cluster-slots": "In a Redis Cluster every key belongs to one of 16,384 slots, and every slot to one server. So a new server means moving slots, not all keys.",
  "eviction-lfu": "The Redis rule lru looks at the last use of a key, and lfu counts how often it is used. See which one keeps the right keys, and when.",
  "lists-cost": "Work at the ends of a Redis list always takes the same time, and the middle takes more. See what a list of a million names costs in memory.",
  "lua-functions": "A Redis function is a script that you store on the server under a name. It is saved with your data and copied to replicas. When does that help?",
  "redis-vs-others": "PostgreSQL is safe on disk and answers almost any question. Redis is quick and knows lists and sets. Memcached is simpler. When does each one fit?",
  "resp-wire-format": "Clients and Redis send each other short messages in a format called RESP. Read one byte by byte, and see why many small commands are slow.",
  "server-settings": "Change Redis settings in a text file, or with CONFIG SET while the server runs. Also what a restart forgets, and how to keep strangers out.",
  "sets-cost": "Work on one member of a Redis set is quick, even with millions. Putting big sets together is slow, and everybody waits. Time and memory in numbers.",
  "src-objects": "In the code of Redis, a key and its value are often one piece of memory. See how it is built, byte by byte, and how a string gets free room.",
  "zset-ranges": "Read a part of a Redis sorted set with ZRANGE, by place or by score, and show a long list page by page while the scores change.",
};

/** Whole sentences, as many as a search result has room for. The first one always stays. */
export function brief(text: string, room = 160): string {
  const all = plain(text).match(/.+?[.?!](?=\s+[A-Z0-9]|$)\s*|.+$/g) ?? [text];
  let out = all[0]!.trim();
  for (const s of all.slice(1)) {
    if (out.length + 1 + s.trim().length > room && out.length >= room / 2) break;
    out += ` ${s.trim()}`;
  }
  return out;
}

const path = { name: "Path", path: "/learn" };
const labs = { name: "Labs", path: "/labs" };
const map = { name: "Architecture", path: "/architecture" };
const projects = { name: "Projects", path: "/system-design" };
const page = (to: string, name: string, heading: [string, string], hue: Hue, art: string, description: string, above: PageInfo["above"] = [], hidden = false): PageInfo => ({ path: to, kind: to === "/" ? "home" : "page", title: PAGE_TITLES[to]!, name, label: name, heading, hue, art, description, above, ...(hidden && { hidden }) });

function build(): PageInfo[] {
  const ready = MODULES.filter(isReady);
  return [
    page("/", "Free online course", ["Learn Redis by trying it", "Nothing to install, no sign-up"], "lilac", "shared", `A free Redis course in plain English: ${content.lessons.length} short lessons and ${LABS.length} labs that run in your browser. No sign-up, and nothing to install.`),
    page("/learn", "Path", ["Learn Redis", "One small step at a time"], "coral", "steps", `Every module and lesson of the course in the best order, from your first command to the source code of Redis. Find a lesson, or start at the beginning.`),
    page("/labs", "Labs", ["Redis labs", "Press, look, understand"], "mustard", "tools", `${LABS.length} small experiments that show how Redis works inside: memory, eviction, snapshots, replication, clusters and more. Each one says what it simplifies.`),
    page("/architecture", "Architecture", ["Inside Redis", "How the parts work together"], "peach", "parts", `Explore how Redis ${BASELINE} works inside: nine interactive views and ${PARTS.length} components, each statement with its source.`),
    page("/architecture/text", "As text", ["Inside Redis", "Every part, as plain text"], "lilac", "scroll", `All ${PARTS.length} components of Redis as plain text: what each one does, what it depends on, and where the docs and the source code say so.`, [map]),
    page("/architecture/sources", "Sources", ["Inside Redis", "Where each fact comes from"], "leaf", "search", "Every page of the Redis docs and every file of its source code behind the architecture section.", [map]),
    page("/system-design", "Projects", ["Design with Redis", "Real problems, your decisions"], "leaf", "fork", "Design real systems with Redis and see what each decision costs. The rate limiter is ready to use, and twelve more projects are planned."),
    page("/system-design/rate-limiter", "Rate limiter", ["Build a rate limiter", "Who may pass, and who waits?"], "coral", "gate", "Stop a user from sending too many requests. Choose how Redis counts, send requests, and see what gets through and what happens when Redis is down.", [projects]),
    page("/challenges", "Challenges", ["Redis exercises", "Try first, then look"], "peach", "estimate", `${CHALLENGES.length} small Redis exercises. Type the commands in your browser, and the page checks the result at once.`),
    page("/reference", "Look up a command", ["Redis commands", "What it does, what it costs"], "mustard", "search", "Look up all 555 Redis commands: what each one does, how long it takes, since which version it exists, and a link to its page in the official docs."),
    page("/playground", "Playground", ["Redis playground", "Type anything, break nothing"], "leaf", "prompt", "Type Redis commands in your browser and see what they change in memory. It is a simulated Redis, so there is nothing to install and nothing can break."),
    page("/glossary", "Word list", ["Redis words", "In plain English"], "lilac", "letters", "The technical words of Redis, each explained in one or two plain sentences with an example."),
    page("/internals", "Source code map", ["The code of Redis", "Which file does what?"], "coral", "code", `A map of the source code of Redis ${BASELINE}: the important files, what each one does, and where to start reading.`),
    page("/progress", "My progress", ["My progress", "Saved only in this browser"], "mustard", "growth", "Your finished lessons and exercises. They are saved only in this browser.", [], true),
    page("/about", "About this site", ["About Keyspace Lab", "How the facts were checked"], "peach", "watch", "What Keyspace Lab is, how its facts about Redis were checked, what the labs leave out, and what the site knows about you."),
    ...ready.flatMap((m): PageInfo[] => {
      const look = moduleLook(m.n);
      const audience = levelOf(m).audience;
      const at = `/modules/${m.slug}`;
      const ids = m.lessons.flatMap((l) => (l.id ? [l.id] : []));
      return [
        { path: at, kind: "module", title: MODULE_TITLES[m.slug]!, name: m.title, label: `Module ${m.n} of ${ready.length}`, heading: [m.title, look.turn], hue: look.hue, art: look.art, description: `${m.summary} Module ${m.n} of a free Redis course: ${ids.length} short lessons in plain English.`, above: [path], module: m.n, audience },
        ...ids.map((id, i): PageInfo => {
          const l = lessonById(id)!;
          return { path: `/learn/${id}`, kind: "lesson", title: LESSON_TITLES[id] ?? plain(l.title), name: plain(l.title), label: `Module ${m.n} / Lesson ${i + 1} of ${ids.length}`, heading: [plain(l.title), look.turn], hue: look.hue, art: look.art, description: ABOUT[id] ?? brief(l.summary), above: [path, { name: m.title, path: at }], module: m.n, audience, teaches: l.objectives.map(plain) };
        }),
      ];
    }),
    ...LABS.map((l): PageInfo => {
      const m = MODULES.find((x) => x.n === l.module)!;
      const look = labLook(l.id);
      return { path: `/labs/${l.id}`, kind: "lab", title: LAB_TITLES[l.id]!, name: l.title, label: "Lab", heading: [l.title, look.turn], hue: moduleLook(l.module).hue, art: look.art, description: `${l.blurb} An interactive Redis lab in your browser.`, above: [labs], module: l.module, audience: levelOf(m).audience };
    }),
  ];
}
let all: PageInfo[] | undefined;
export const allPages = () => (all ??= build());
export function pageInfo(at: string): PageInfo {
  const p = allPages().find((x) => x.path === at);
  if (!p) throw new Error(`src/lib/pages.ts does not know the page ${at}`);
  return p;
}
/** The countdown before the opening. It is no page of the site, so it isn't in the list. */
export const OPENING: PageInfo = {
  path: "/opening",
  kind: "home",
  title: `${SITE.name}: a free Redis course, opens ${openingDay()}`,
  name: "Opening",
  label: "Free online course",
  heading: ["Learn Redis by trying it", `Opens ${openingDay()}`],
  hue: "lilac",
  art: "clock",
  description: `A free Redis course in plain English opens here on ${openingDay()}: ${content.lessons.length} short lessons and ${LABS.length} labs that run in your browser. No sign-up.`,
  above: [],
};
/** Where the build puts the picture of a page. */
export const pictureOf = (at: string) => `/share${at === "/" ? "/home" : at}.png`;
