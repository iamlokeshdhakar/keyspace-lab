/** The practice projects: their facts, every decision, and that a good design is possible in each one. */
import { existsSync, writeFileSync } from "node:fs";
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { describe, expect, it } from "vitest";
import RateLimiterPage from "@/app/system-design/rate-limiter/page";
import { labById } from "@/data/labs";
import { PROJECTS, projectPath } from "@/data/projects";
import { formatReply } from "@/engine/reply";
import { MiniRedis } from "@/engine/redis";
import { lessonById } from "@/lib/content";
import { allPages } from "@/lib/pages";
import { RateLimiterScreen } from "@/screens/RateLimiter";
import { BusyCacheScreen, ends, HOT, loads, serverOf } from "@/screens/projects/BusyCache";
import { CorrectCacheScreen, lagged } from "@/screens/projects/CorrectCache";
import { GlobalLimiterScreen, minute, type Design } from "@/screens/projects/GlobalLimiter";
import { backlog, JobQueueScreen } from "@/screens/projects/JobQueue";
import { byName, byTime, joined, LeaderboardScreen, TIED } from "@/screens/projects/Leaderboard";
import { LocksScreen, nights } from "@/screens/projects/Locks";
import { NotificationsScreen, shown } from "@/screens/projects/Notifications";
import { dots, OnlineScreen } from "@/screens/projects/Online";
import { deliver, lanes, missed, ServiceMessagesScreen } from "@/screens/projects/ServiceMessages";
import { endOf, fill, SessionsScreen, tries } from "@/screens/projects/Sessions";
import { base62, hits, ShortLinksScreen, used, visits } from "@/screens/projects/ShortLinks";
import { estimated, VisitorCounterScreen } from "@/screens/projects/VisitorCounter";

const text = () => document.body.textContent ?? "";
const step = (n: number) => within(screen.getByRole("region", { name: new RegExp(`^Step ${n}:`) }));
const press = (n: number, name: string | RegExp, times = 1) => {
  for (let i = 0; i < times; i++) fireEvent.click(step(n).getByRole("button", { name }));
};
const slide = (n: number, name: string | RegExp, value: number) => fireEvent.change(step(n).getByRole("slider", { name: typeof name === "string" ? new RegExp(`^${name}`) : name }), { target: { value: String(value) } });
const terms: string[] = [];
const lines = (n: number) => step(n).getByRole("log").textContent ?? "";
const bad = () => [...document.querySelectorAll(".goals li")].filter((x) => x.textContent!.startsWith("✕")).map((x) => x.textContent);
const works = () => expect(bad()).toEqual([]);

const SCREENS: Record<string, ReactNode> = {
  "rate-limiter": <RateLimiterScreen />, "short-links": <ShortLinksScreen />, leaderboard: <LeaderboardScreen />, "login-sessions": <SessionsScreen />, "job-queue": <JobQueueScreen />, locks: <LocksScreen />,
  "visitor-counter": <VisitorCounterScreen />, "who-is-online": <OnlineScreen />, notifications: <NotificationsScreen />, "correct-cache": <CorrectCacheScreen />, "busy-cache": <BusyCacheScreen />, "service-messages": <ServiceMessagesScreen />, "global-limiter": <GlobalLimiterScreen />,
};

describe("the list of projects", () => {
  it("has a page, lessons, labs and docs for each one", () => {
    expect(PROJECTS.map((p) => p.id)).toEqual(Object.keys(SCREENS));
    for (const p of PROJECTS) {
      expect(existsSync(`src/app/system-design/${p.id}/page.tsx`), p.id).toBe(true);
      expect(allPages().some((x) => x.path === projectPath(p.id)), p.id).toBe(true);
      for (const l of p.lessons) expect(lessonById(l), l).toBeTruthy();
      for (const l of p.labs) expect(labById(l), l).toBeTruthy();
      expect(p.lessons.length).toBeGreaterThan(3);
      expect(p.docs.length).toBeGreaterThan(1);
      expect(p.limits.length).toBeGreaterThan(60);
    }
    render(<RateLimiterPage />);
    expect(screen.getByRole("link", { name: "Short links" }).getAttribute("href")).toBe("/system-design/short-links");
    expect(document.querySelector('a[href="https://redis.io/docs/latest/develop/use-cases/rate-limiter/"]')).toBeTruthy();
  });
});

/** Every text on the page, in the state that it is in now. */
const said = () => [...document.querySelectorAll(".project :is(p, li, td, summary)")].filter((x) => !x.querySelector("p, li")).map((x) => [...x.childNodes].map((n) => ((n as Element).tagName === "CODE" ? "x" : n.textContent)).join(""));
describe.each(Object.entries(SCREENS))("%s", (id, el) => {
  it("has numbered steps, no doubled ID and no accessibility problem, before and after every choice", async () => {
    const { container } = render(<main>{el}</main>);
    const stages = screen.getAllByRole("region", { name: /^Step \d+:/ });
    stages.forEach((s, i) => expect(s.textContent).toContain(`Step ${i + 1} of ${stages.length}`));
    expect(text()).toContain("Your design isn't ready yet.");
    const all = new Set(said());
    const check = async () => {
      const r = await axe.run(container, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
      expect(r.violations.map((v) => `${v.id}: ${v.nodes[0]!.html}`)).toEqual([]);
    };
    await check();
    // Every button that is there at the start, once.
    for (const b of screen.getAllByRole("button")) {
      if (!b.isConnected || (b as HTMLButtonElement).disabled) continue;
      fireEvent.click(b);
      said().forEach((x) => all.add(x));
    }
    for (const s of screen.queryAllByRole("slider") as HTMLInputElement[])
      for (const v of [s.max, s.min]) {
        fireEvent.change(s, { target: { value: v } });
        said().forEach((x) => all.add(x));
      }
    await act(async () => {});
    await check();
    expect(text()).not.toMatch(/undefined|NaN|\[object|Infinity|LAB '|\(error\)/);
    if (id !== "rate-limiter") {
      const long = [...all].flatMap((x) => x.split(/(?<=[.?!:])\s+/)).filter((x) => x.split(/\s+/).length > 30);
      expect(long).toEqual([]);
    }
    expect([...all].filter((x) => /[–—!]|\bvery very\b|under the hood|out of the box|rule of thumb|on the wire|for free\b/.test(x.replace(/"[^"]*"/g, "")))).toEqual([]);
  }, 60_000);
});

describe("short links", () => {
  it("counts codes, and shows a cache that a robot disturbs", () => {
    expect([base62(0), base62(61), base62(62), base62(125_001)]).toEqual(["0", "z", "10", "WW9"]);
    expect(used(100_000, 6)).toBeCloseTo((100_000 * 3650) / 62 ** 6, 10);
    const people = visits(8000, 1000, false);
    const robot = visits(8000, 1000, true);
    expect(hits(people, 100, "lru") / 8000).toBeGreaterThan(0.45);
    expect(hits(robot, 100, "lfu")).toBeGreaterThan(hits(robot, 100, "lru") * 1.2);
    expect(hits(people, 1000, "lru")).toBe(8000 - new Set(people).size);
  });
  it("lets you make every decision", () => {
    render(<ShortLinksScreen />);
    press(1, "Some links are private");
    press(2, "Shorten with the counter", 2);
    expect(lines(2)).toContain("125,002 written with 62 letters and digits is WWA.");
    press(2, "Shorten with a random code", 3);
    expect(lines(2)).toContain("The code k7Qp2Z is taken");
    press(2, "WW9");
    expect(text()).toContain("Right. The codes follow each other");
    press(2, "A counter");
    expect(bad().join()).toContain("people can find the next one");
    press(2, "Random letters");
    press(4, "Only Redis, without saving");
    expect(bad().join()).toContain("all links are gone");
    press(4, "A database, and copies in Redis");
    press(5, "Remember that it doesn't exist");
    expect(bad().join()).toContain("tries a new code each time");
    press(5, "Ask a Bloom filter first");
    press(6, "301, for good");
    press(6, "Open the link", 4);
    expect(step(6).getByText("Visits that you counted").parentElement!.textContent).toBe("1Visits that you counted");
    press(6, "302, this time");
    press(6, "Open the link", 4);
    expect(step(6).getByText("Visits that you counted").parentElement!.textContent).toBe("4Visits that you counted");
    works();
    slide(2, "Length of your codes", 4);
    expect(bad().join()).toContain("Choose longer codes");
  });
});

describe("leaderboard", () => {
  it("orders the same points by name, or by time", () => {
    const r = new MiniRedis({});
    r.exec(`ZADD b ${TIED.map(([n]) => `120 ${n}`).join(" ")}`);
    expect(formatReply(r.exec("ZRANGE b 0 -1 REV").reply)).toBe(byName().map((n, i) => `${i + 1}) "${n}"`).join("\n"));
    expect(byTime()).toEqual(["Ben", "Leo", "Zoe"]);
    r.exec(`ZADD t ${TIED.map(([n, at]) => `${joined(120, at)} ${n}`).join(" ")}`);
    expect(formatReply(r.exec("ZRANGE t 0 -1 REV").reply)).toContain('1) "Ben"');
    expect(joined(121, 9_999_999)).toBeGreaterThan(joined(120, 0));
  });
  it("lets you make every decision", () => {
    render(<LeaderboardScreen />);
    press(1, /^All rounds together/);
    press(3, "Mia plays a round");
    press(3, "Send the last message again");
    expect(step(3).getByRole("group", { name: "Table: the board" }).textContent).toContain("Mia330");
    press(3, /^An ID for each round/);
    press(3, "Mia plays a round");
    press(3, "Send the last message again");
    expect(step(3).getByRole("group", { name: "Table: the board" }).textContent).toContain("Mia240");
    expect(step(3).getByText(/counted already/)).toBeTruthy();
    press(1, /^Her best round/);
    press(3, "Mia plays a round", 2);
    press(3, "Send the last message again");
    expect(step(3).getByRole("group", { name: "Table: the board" }).textContent).toContain("Mia170");
    press(4, "Whoever was first");
    press(4, "10,000,000,000");
    expect(text()).toContain("That is too long to be exact.");
    press(4, "900,000,000");
    expect(text()).toContain("900,000,000 points become 9,000,000,010,000,000. That fits.");
    press(5, "A key for each week");
    press(5, "Add both weeks");
    slide(6, "Rounds that end each second", 300);
    expect(bad().join()).toContain("One part gets 300 thousand");
    slide(6, "Parts", 4);
    press(7, /^Build the board again/);
    works();
  });
});

describe("login sessions", () => {
  it("ends a login after a pause, after a fixed time, or both", () => {
    expect(endOf("idle", 30, 480, 20, 840)).toBe(870);
    expect(endOf("fixed", 30, 480, 20, 840)).toBe(480);
    expect(endOf("both", 30, 480, 20, 840)).toBe(480);
    expect(endOf("idle", 30, 480, 60, 840)).toBe(30);
    expect(tries(32, 500_000, 1000)).toBeCloseTo(4.29, 1);
  });
  it("loses sessions when a cache shares the memory", () => {
    expect(fill("apart")).toEqual({ logins: 40, refused: 0 });
    const no = fill("noeviction");
    expect(no.logins).toBe(40);
    expect(no.refused).toBeGreaterThan(0);
    expect(fill("volatile-ttl").logins).toBeLessThan(5);
    expect(fill("allkeys-lru").logins).toBeLessThan(40);
  });
  it("lets you make every decision", () => {
    render(<SessionsScreen />);
    press(2, "Open a page");
    expect(text()).toContain("Server 2 answers: Please log in.");
    press(2, "In Redis");
    press(2, "Restart server 1");
    press(2, "Open a page", 2);
    expect(text()).toContain("Server 1 answers: Hello Mia.");
    press(3, "Log in");
    press(3, "Wait 20 minutes");
    press(3, "Open a page");
    press(3, "Wait 20 minutes");
    press(3, "Open a page");
    expect(lines(3)).not.toContain("shows the login page");
    press(3, "Wait an hour");
    press(3, "Open a page");
    expect(lines(3)).toContain("There is no such session");
    press(4, "After a pause");
    expect(bad().join()).toContain("thief");
    press(4, /^After a pause, and/);
    press(5, "Keep a set for each user");
    press(6, "Random bits");
    slide(6, "Random bits in the ID", 128);
    expect(text()).toContain("more than a million years");
    press(7, "A Redis of its own for sessions");
    press(8, "Save every change");
    works();
  });
});

describe("job queue", () => {
  const crash = (way: string) => {
    press(3, new RegExp(`^${way}`));
    press(3, "Add a job", 2);
    press(3, "Worker takes a job");
    press(3, "Crash the worker");
    press(3, "One minute later");
  };
  const stat = (n: number, name: string) => step(n).getByText(name).parentElement!.textContent!.replace(name, "");
  it("loses a job only with RPOP", () => {
    render(<JobQueueScreen />);
    crash("RPOP");
    expect([stat(3, "Lost"), stat(3, "Waiting")]).toEqual(["1", "1"]);
    crash("LMOVE");
    expect([stat(3, "Left behind by a crash"), stat(3, "Waiting")]).toEqual(["0", "2"]);
    for (let i = 0; i < 2; i++) {
      press(3, "Worker takes a job");
      press(3, "Worker is done");
    }
    expect([stat(3, "Done"), stat(3, "Waiting")]).toEqual(["2", "0"]);
    crash("A stream");
    expect([stat(3, "Left behind by a crash"), stat(3, "The worker has")]).toEqual(["0", "video-1"]);
    press(3, "Worker is done");
    press(3, "Worker takes a job");
    press(3, "Worker is done");
    expect(stat(3, "Done")).toBe("2");
    expect(step(3).getByRole("button", { name: "Worker takes a job" })).toHaveProperty("disabled", true);
  });
  it("lets you make every decision", () => {
    expect(backlog(20, 4, 60)).toBe(18_000);
    render(<JobQueueScreen />);
    press(1, "That does harm");
    press(3, /^A stream/);
    press(4, "Mark the job before the work");
    expect(bad().join()).toContain("nobody does the job at all");
    press(4, "Give the ID of the job to the other side");
    press(5, "Give up after five tries");
    press(5, "Try video 13", 5);
    expect(text()).toContain("The job is in jobs:failed now");
    expect(bad().join()).toContain("You need at least 80 workers");
    slide(6, "Workers", 90);
    press(7, "Delete each one when it is done");
    works();
  });
});

describe("locks", () => {
  it("knows when two servers work at once", () => {
    expect(nights(40, 30, false, null)).toMatchObject({ held: 30, both: 10 });
    expect(nights(40, 60, false, null)).toMatchObject({ held: 40, both: 0 });
    expect(nights(40, 30, true, null)).toMatchObject({ held: 40, both: 0 });
    expect(nights(40, 60, false, 20)).toMatchObject({ held: 60, worked: 20, both: 0 });
    expect(nights(40, 30, true, 20)).toMatchObject({ held: 50, worked: 20, both: 0 });
  });
  it("lets you make every decision", () => {
    render(<LocksScreen />);
    press(1, "It does harm");
    press(2, "Two o'clock");
    press(2, "Crash server 1");
    press(2, "The next night");
    expect(lines(2)).toContain("(integer) -1");
    expect(text()).toContain("Nobody sends invoices any more.");
    expect(bad().join()).toContain("For 10 seconds, two servers work at the same time");
    press(3, "Yes, while it works");
    press(4, /^Put the date/);
    press(5, "Delete the key");
    expect(text()).toContain("this was the lock of server 2");
    press(5, "Delete it only if it is still mine");
    press(6, "Only the lock");
    expect(bad().join()).toContain("A lock with a time to live can't rule this out alone");
    press(6, "A rule in the database");
    press(7, "One Redis with a copy");
    works();
  });
});

describe("visitor counter", () => {
  it("estimates within the error that the docs give", () => {
    for (const n of [100, 1000, 10_000, 50_000]) {
      const { count, bytes } = estimated(n);
      expect(Math.abs(count - n) / n, String(n)).toBeLessThan(0.0243);
      expect(bytes).toBeLessThan(14_500);
    }
  });
  it("lets you make every decision", () => {
    render(<VisitorCounterScreen />);
    press(1, "To write a bill");
    press(2, "Mia opens the page", 2);
    press(2, "Leo opens the page");
    expect(lines(2)).toContain("(integer) 3");
    press(3, "HyperLogLog");
    expect(bad().join()).toContain("You need an exact number");
    press(1, "To show it on the page");
    press(4, "Add the three days");
    press(4, "Count them together");
    expect(lines(4)).toMatch(/adds them: 7\..*\(integer\) 3$/);
    press(4, "Combine the days");
    press(5, "Mia reads");
    press(5, "Leo reads");
    press(5, "Count the last five minutes");
    expect(lines(5)).toMatch(/\(integer\) 2$/);
    for (let i = 0; i < 5; i++) {
      press(5, "One minute later");
      press(5, "Leo reads");
    }
    press(5, "Count the last five minutes");
    expect(lines(5)).toMatch(/\(integer\) 1$/);
    press(6, "Each server collects for one second");
    press(7, "Show the article without the number");
    works();
  });
});

describe("who is online", () => {
  it("blinks when the time is too short", () => {
    expect(dots(30, 40).gaps).toBeGreaterThan(2);
    expect(dots(30, 100).gaps).toBe(0);
    expect(dots(30, 100).late).toBeLessThanOrEqual(100);
    expect(dots(10, 10).signals.filter((s) => !s.ok).length).toBeGreaterThan(5);
  });
  it("lets you make every decision", () => {
    render(<OnlineScreen />);
    press(2, "Mia's phone sends a signal");
    press(2, "Wait 30 seconds", 2);
    press(2, "Is Mia online?");
    expect(lines(2)).toMatch(/\(integer\) 0.*\(integer\) -2$/);
    press(3, "How many are online?");
    expect(lines(3)).toMatch(/\(integer\) 2$/);
    press(3, "Mia sends a signal");
    press(3, "How many are online?");
    expect(lines(3)).toMatch(/\(integer\) 3$/);
    press(3, "Clean up");
    expect(lines(3)).toMatch(/\(integer\) 1$/);
    press(3, "One sorted set");
    slide(1, /^The dot may be wrong/, 120);
    slide(4, /^Gone after/, 100);
    press(5, "Close the laptop");
    press(5, "Is Mia online?");
    expect(lines(5)).toContain("Her dot is grey, although her phone is on.");
    press(5, "Each device");
    press(6, "Only for the chats on the screen");
    press(7, "Start empty");
    works();
  });
});

describe("notifications", () => {
  it("shows which messages arrive", () => {
    expect([shown("live"), shown("inbox"), shown("both"), shown("last")]).toEqual([[3, 4], [1, 2, 4], [1, 2, 3, 4], [1, 2, 3, 4]]);
  });
  it("lets you make every decision", () => {
    render(<NotificationsScreen />);
    press(1, "No, it must arrive");
    press(2, "Send Mia a message");
    press(2, "Close Mia's page");
    press(2, "Send Mia a message", 2);
    expect(lines(2)).toContain("(integer) 0");
    expect(step(2).getByText("Lost").parentElement!.textContent).toBe("2Lost");
    press(3, "Send, then save");
    expect(bad().join()).toContain("messages must arrive");
    press(3, "Save, then send");
    press(4, "Read the inbox, then listen");
    expect(bad().join()).toContain("Message 3 falls between");
    press(4, "Listen, then read the inbox");
    press(5, "Send Mia a message", 3);
    press(5, "What is new?");
    expect(lines(5)).toContain("The bell shows 3.");
    press(5, "Mia opens the list");
    press(5, "Send Mia a message");
    press(5, "What is new?");
    expect(lines(5)).toMatch(/The bell shows 1\.$/);
    press(5, "The ID of the last seen message");
    press(6, "A channel for each user");
    press(7, "Both");
    works();
  });
});

describe("a correct cache", () => {
  it("knows when the old price comes back", () => {
    expect(lagged("none", 300, 100)).toEqual({ back: true, until: Infinity });
    expect(lagged("none", 300, 300).back).toBe(false);
    expect(lagged("primary", 300, 100).back).toBe(false);
    expect(lagged("second", 300, 100)).toEqual({ back: true, until: 500 });
  });
  it("lets you make every decision", () => {
    render(<CorrectCacheScreen />);
    press(3, "Write the new price into Redis");
    expect(text()).toContain("2 of 6 orders");
    press(3, "Delete the copy");
    press(4, "Redis first");
    expect(bad().join()).toContain("put the old price back");
    press(4, "Database first");
    press(5, "Rely on the time to live");
    expect(bad().join()).toContain("If the message to Redis gets lost");
    press(5, "Write down what has to be deleted");
    expect(text()).toContain("The old price is back in Redis");
    press(6, "Delete a second time");
    press(7, "Remember which pages show it");
    works();
  });
});

describe("a busy cache", () => {
  it("doesn't get better with more servers when one key is popular", () => {
    const base = { total: 600, hot: 50, way: "none" as const, copies: 8, replicas: 2, web: 50 };
    const top = (p: Partial<Parameters<typeof loads>[0]>) => Math.max(...loads({ ...base, servers: 4, ...p }).busiest);
    expect(top({ servers: 16 })).toBeGreaterThan(300);
    expect(top({ servers: 8, way: "local" })).toBeLessThan(40);
    expect(loads({ ...base, servers: 6 }).busiest.reduce((a, b) => a + b, 0)).toBeCloseTo(600);
    expect(loads({ ...base, servers: 6, way: "copies" }).busiest.reduce((a, b) => a + b, 0)).toBeCloseTo(600);
    expect(serverOf(HOT, 4)).toBeLessThan(4);
    expect(Math.max(...ends(0))).toBe(6000);
    expect(ends(20).reduce((a, b) => a + b, 0)).toBe(6000);
    expect(Math.max(...ends(20))).toBeLessThan(1000);
  });
  it("lets you make every decision", () => {
    render(<BusyCacheScreen />);
    slide(2, "Redis servers", 8);
    expect(bad().join()).toContain("The busiest server gets 338 thousand");
    press(3, "Each web server remembers it");
    press(4, "Let the database answer");
    expect(bad().join()).toContain("75 thousand questions a second go to a database that can answer 20");
    press(4, "A replica takes over");
    slide(5, "Add or take away by chance", 20);
    press(7, "Show an older page");
    works();
  });
});

describe("messages between services", () => {
  it("delivers in three ways", () => {
    const orders = [true, true, false, false].map((mailOn) => ({ mailOn }));
    expect(deliver("pubsub", orders, true).mail).toEqual([1, 2]);
    expect(deliver("stream", orders, true).mail).toEqual([1, 2, 3, 4]);
    expect(deliver("stream", orders, false).mail).toEqual([1, 2]);
    expect(Object.values(deliver("list", orders, true)).flat().sort()).toEqual([1, 2, 3, 4]);
    expect(missed(20, 8, 100_000)).toBe(476_000);
    expect(lanes("many").order).toEqual(["created", "cancelled", "paid"]);
    expect(lanes("one").order).toEqual(["created", "paid", "cancelled"]);
  });
  it("lets you make every decision", () => {
    render(<ServiceMessagesScreen />);
    press(2, /^A stream with/);
    press(3, "Add an order", 3);
    press(3, "The stock program reads one", 3);
    press(3, "The mail program reads one");
    press(3, "Who is behind?");
    expect(lines(3)).toContain("mail: 2 still to read. sales: 3 still to read. stock: 0 still to read.");
    press(4, /^Only the database/);
    press(5, "It remembers what it has done");
    press(6, "Two workers for one stream");
    expect(text()).toContain("created, cancelled, paid. That is wrong.");
    press(6, "Two streams, one worker each");
    press(7, "Keep a number of messages");
    expect(bad().join()).toContain("476,000 messages would be gone");
    press(7, "Keep three days");
    works();
  });
});

describe("a limiter for several countries", () => {
  it("compares five designs", () => {
    const run = (d: Design, v: "normal" | "travel" | "attack", sync = 5) => minute(d, v, 100, sync);
    expect(run("center", "attack")).toMatchObject({ sent: 900, allowed: 100, unfair: 0 });
    expect(run("alone", "attack").allowed).toBe(300);
    expect(run("split", "normal")).toMatchObject({ allowed: 33, unfair: 27 });
    expect(run("home", "normal").wait).toBe(1);
    expect(run("share", "attack", 1).allowed).toBeLessThanOrEqual(run("share", "attack", 20).allowed);
    expect(run("share", "normal")).toMatchObject({ allowed: 60, unfair: 0 });
  });
  it("lets you make every decision", () => {
    render(<GlobalLimiterScreen />);
    press(3, "One Redis in Frankfurt");
    expect(bad().join()).toContain("the counter adds up to 90 ms");
    press(3, "Each place counts alone");
    expect(bad().join()).toContain("300 requests got through");
    press(3, "Count here, and tell the others");
    slide(4, /^The places tell each other/, 1);
    press(5, "Go on with the last numbers");
    works();
    slide(1, "Too many requests that you accept", 0);
    expect(bad().length).toBeLessThan(2);
  });
});

it("writes down every command that the pages run, for a check on a real server", () => {
  if (!process.env.PROJECT_COMMANDS) return;
  for (const [id, el] of Object.entries(SCREENS)) {
    render(<main>{el}</main>);
    for (let round = 0; round < 4; round++) for (const b of screen.getAllByRole("button")) if (b.isConnected && !/Start again/.test(b.textContent ?? "")) fireEvent.click(b);
    document.querySelectorAll(".codebox code, .codebox pre").forEach((c) => terms.push(`CODE ${id}\n${c.textContent}`));
    document.querySelectorAll(".term-out").forEach((t) => terms.push(`TERM ${id}\n${[...t.children].map((x) => x.textContent).join("\n")}`));
    cleanup();
  }
  writeFileSync(process.env.PROJECT_COMMANDS, terms.join("\n====\n"));
});
