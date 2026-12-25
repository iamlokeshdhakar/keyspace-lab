import { SITE } from "@/site";

/** The moment of the opening in milliseconds, or undefined when src/site.ts names none. A wrong date stops the build. */
export function opening(raw: string = SITE.opens): number | undefined {
  if (!raw.trim()) return undefined;
  const at = Date.parse(raw);
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)$/.test(raw) || Number.isNaN(at)) throw new Error(`"opens" in src/site.ts is "${raw}". It should look like 2030-01-01T00:00:00+05:30, with the distance to UTC at the end.`);
  return at;
}
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** The date as it stands in the setting, so in its own time zone: "January 1, 2027". */
export const openingDay = (raw: string = SITE.opens) => `${MONTHS[Number(raw.slice(5, 7)) - 1]} ${Number(raw.slice(8, 10))}, ${raw.slice(0, 4)}`;
export const openingTime = (raw: string = SITE.opens) => `${raw.slice(11, 16)} ${SITE.opensZone}`;

/** What is left in seconds. It rounds up, so the clock shows 1 in the last second, and 0 only when it is over. */
export const secondsLeft = (at: number, now: number) => Math.max(0, Math.ceil((at - now) / 1000));
export function parts(s: number): [string, number][] {
  return [["days", Math.floor(s / 86400)], ["hours", Math.floor(s / 3600) % 24], ["minutes", Math.floor(s / 60) % 60], ["seconds", s % 60]];
}

/** Where the countdown asks for the time of the server. */
export const CLOCK = "/opening/now";
/** The cookie of somebody who looks at the site before the opening. Visitors never get one. */
export const LOOK = "keyspace-look";
/** These are the same before and after: the icons, and the picture of the countdown. */
const ALWAYS = /^\/(favicon\.ico|icon[\w-]*\.(svg|png)|apple-icon\.png|manifest\.webmanifest|share\/opening\.png)$/;
const OWN = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export type Answer =
  | { what: "site"; hidden?: boolean }
  | { what: "countdown"; hidden: boolean }
  | { what: "clock"; now: number }
  | { what: "robots" }
  | { what: "nothing" }
  | { what: "home" }
  | { what: "look"; on: boolean };

/** Decides what an address answers. It knows only what it is given, so a test can stand at any moment. */
export function answer(q: { path: string; host: string; now: number; asked: string | null; cookie: string | undefined; word: string; opens?: string }): Answer {
  const at = opening(q.opens ?? SITE.opens);
  if (at === undefined || q.now >= at) {
    if (q.path === CLOCK) return { what: "clock", now: q.now };
    if (q.asked !== null) return { what: "look", on: false };
    return q.path === "/opening" ? { what: "home" } : { what: "site" };
  }
  if (q.path === CLOCK) return { what: "clock", now: q.now };
  if (ALWAYS.test(q.path)) return { what: "site" };
  if (q.asked !== null && (q.asked === "off" || q.asked === q.word)) return { what: "look", on: q.asked !== "off" };
  // On your own computer the site is open, and /opening shows the countdown.
  if (OWN.test(q.host)) return { what: "site" };
  if (q.cookie === q.word) return { what: "site", hidden: true };
  if (q.path === "/robots.txt") return { what: "robots" };
  // A sitemap now would send search engines to 290 countdowns.
  if (/\.\w+$/.test(q.path)) return { what: "nothing" };
  return { what: "countdown", hidden: q.path !== "/" };
}
