/** The countdown before the opening: what the server answers at each moment, and what an open page does. */
import { act, render, screen } from "@testing-library/react";
import { globSync, readFileSync } from "node:fs";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Countdown } from "@/components/Countdown";
import { answer, CLOCK, opening, openingDay, openingTime, parts, secondsLeft } from "@/lib/opening";
import { allPages } from "@/lib/pages";
import { WORD } from "@/look";
import { SITE } from "@/site";

const opens = "2027-01-01T00:00:00+05:30";
const AT = Date.UTC(2026, 11, 31, 18, 30);
const get = (path: string, now: number, more: Partial<Parameters<typeof answer>[0]> = {}) => answer({ path, now, host: "keyspace-lab.vercel.app", asked: null, cookie: undefined, word: "word", opens, ...more });

describe("the moment", () => {
  it("is one for the whole world, and a wrong one stops the build", () => {
    expect(opening(opens)).toBe(AT);
    expect(opening("")).toBeUndefined();
    for (const bad of ["2027-01-01", "2027-01-01T00:00:00", "2027-13-01T00:00:00Z", "tomorrow"]) expect(() => opening(bad), bad).toThrow(/src\/site\.ts/);
    expect(openingDay(opens)).toBe("January 1, 2027");
    expect(openingTime(opens)).toBe("00:00 India time");
  });
  it("is reached in whole seconds that round up", () => {
    expect(secondsLeft(AT, AT - 1)).toBe(1);
    expect(secondsLeft(AT, AT)).toBe(0);
    expect(secondsLeft(AT, AT + 5000)).toBe(0);
    expect(parts(6 * 86400 + 3 * 3600 + 41 * 60 + 9).map((p) => p[1])).toEqual([6, 3, 41, 9]);
  });
  it("stands in one file", () => {
    if (!SITE.opens) return;
    expect(globSync("src/**/*.{ts,tsx}").filter((f) => readFileSync(f, "utf8").includes(SITE.opens)).map((f) => f.replaceAll("\\", "/"))).toEqual(["src/site.ts"]);
  });
});

describe("before the opening", () => {
  const now = AT - 1;
  it("every page of the site and every wrong address is the countdown, and only the home page may be listed", () => {
    for (const p of [...allPages().map((x) => x.path), "/nothing", "/opening", "/learn/strings-sds/"]) expect(get(p, now), p).toEqual({ what: "countdown", hidden: p !== "/" });
  });
  it("robots.txt doesn't name a sitemap, and there is no sitemap, no llms.txt and no picture of a lesson", () => {
    expect(get("/robots.txt", now)).toEqual({ what: "robots" });
    for (const p of ["/sitemap.xml", "/llms.txt", "/share/learn/strings-sds.png", "/learn/strings-sds.rsc", "/learn/strings-sds.html"]) expect(get(p, now), p).toEqual({ what: "nothing" });
  });
  it("the countdown has its icons and its own picture", () => {
    for (const p of ["/favicon.ico", "/icon.svg", "/icon-192.png", "/apple-icon.png", "/manifest.webmanifest", "/share/opening.png"]) expect(get(p, now), p).toEqual({ what: "site" });
  });
  it("the word opens the site for one browser, and nothing else does", () => {
    expect(get("/labs", now, { asked: "word" })).toEqual({ what: "look", on: true });
    expect(get("/labs", now, { cookie: "word" })).toEqual({ what: "site", hidden: true });
    expect(get("/labs", now, { asked: "off", cookie: "word" })).toEqual({ what: "look", on: false });
    for (const wrong of ["", "Word", "words"]) {
      expect(get("/labs", now, { asked: wrong }).what).toBe("countdown");
      expect(get("/labs", now, { cookie: wrong }).what).toBe("countdown");
    }
  });
  it("the site is open on your own computer", () => {
    for (const host of ["localhost:3000", "127.0.0.1:3000", "localhost"]) expect(get("/labs", now, { host }), host).toEqual({ what: "site" });
    expect(get("/labs", now, { host: "localhost.example.com" }).what).toBe("countdown");
  });
  it("only the server's own code knows the word", () => {
    expect(WORD.length).toBeGreaterThan(12);
    expect(globSync("src/**/*.{ts,tsx}").map((f) => f.replaceAll("\\", "/")).filter((f) => /["']@\/look["']|\.\/look["']/.test(readFileSync(f, "utf8")))).toEqual(["src/proxy.ts"]);
  });
});

describe("from the moment on", () => {
  it("every address gives the site, without a new build", () => {
    for (const now of [AT, AT + 1, AT + 1e10]) {
      for (const p of [...allPages().map((x) => x.path), "/robots.txt", "/sitemap.xml", "/llms.txt", "/share/learn.png", "/nothing"]) expect(get(p, now), p).toEqual({ what: "site" });
      expect(get("/opening", now)).toEqual({ what: "home" });
      expect(get("/labs", now, { asked: "word" })).toEqual({ what: "look", on: false });
      expect(get(CLOCK, now)).toEqual({ what: "clock", now });
    }
  });
  it("there is no countdown at all without a date", () => expect(get("/labs", 0, { opens: "" })).toEqual({ what: "site" }));
});

describe("an open page", () => {
  const reload = vi.fn();
  let server = 0;
  let down = false;
  const page = () => <Countdown at={AT} day="January 1, 2027" time="00:00 India time" inside="181 short lessons, 60 labs and 179 exercises" />;
  const shown = () => [...document.querySelectorAll(".clock b")].map((b) => b.textContent).join(":");
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  /** The server's clock moves with the test's clock, but it can stand somewhere else. */
  beforeEach(() => {
    vi.useFakeTimers();
    reload.mockClear();
    down = false;
    vi.stubGlobal("location", { reload, href: "https://example.com/", pathname: "/" });
    vi.stubGlobal("fetch", async () => {
      if (down) throw new Error("down");
      const now = Date.now() + server;
      return { ok: true, json: async () => ({ now, opens: AT }) };
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  it("counts by the server's clock, although the device is two hours ahead", async () => {
    vi.setSystemTime(AT - 10_000 + 7_200_000);
    server = -7_200_000;
    render(page());
    expect(shown()).toBe("··:··:··:··");
    await wait(0);
    expect(shown()).toBe("00:00:00:10");
    expect(document.querySelector(".ttl-line")!.textContent).toContain("(integer) 10");
    await wait(4100);
    expect(shown()).toBe("00:00:00:06");
    expect(reload).not.toHaveBeenCalled();
    await wait(7100);
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("loads the site when the moment comes, not before", async () => {
    server = 0;
    vi.setSystemTime(AT - 90_000);
    render(page());
    await wait(89_900);
    expect(shown()).toBe("00:00:00:01");
    expect(reload).not.toHaveBeenCalled();
    await wait(1300);
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("goes on with the device's clock when the server doesn't answer, and asks until it does", async () => {
    server = 0;
    down = true;
    vi.setSystemTime(AT - 3000);
    render(page());
    await wait(0);
    expect(shown()).toBe("00:00:00:03");
    await wait(10_000);
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "load it again" })).toBeTruthy();
    down = false;
    await wait(5100);
    expect(reload).toHaveBeenCalled();
  });
  it("doesn't load itself again and again when it is an old copy", async () => {
    server = 0;
    vi.setSystemTime(AT + 60_000);
    render(page());
    await wait(7000);
    expect(reload).not.toHaveBeenCalled();
    await wait(1500);
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("is right again at once after the computer has slept", async () => {
    server = 0;
    vi.setSystemTime(AT - 100_000);
    render(page());
    await wait(0);
    vi.setSystemTime(AT - 20_000);
    document.dispatchEvent(new Event("visibilitychange"));
    await wait(0);
    expect(shown()).toBe("00:00:00:20");
  });
  it("has no fault that axe can find, and makes sense without scripts", async () => {
    vi.useRealTimers();
    const { container } = render(page());
    const found = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(found.violations.map((v) => v.id)).toEqual([]);
    const css = readFileSync("src/styles/opening.css", "utf8");
    expect(css).toContain("html:not(.js) .needs-js");
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \.burst \{ animation: none/);
  });
});
