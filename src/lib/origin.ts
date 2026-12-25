import { SITE } from "@/site";

/** The address from src/site.ts without a slash at the end. A wrong one stops the build, because every page would carry it. */
export function origin(raw: string = SITE.url): string {
  const no = (why: string) => new Error(`The url in src/site.ts is "${raw}". ${why} It should look like https://example.com`);
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw no("That is not a web address.");
  }
  if (u.protocol !== "https:") throw no("It has to start with https://.");
  if (u.pathname !== "/" || u.search || u.hash || u.username) throw no("It must not have a path or anything after the name.");
  if (!u.hostname.includes(".")) throw no("Use the public name of the site.");
  return u.origin;
}

/** The link for mistake reports: mail for an email address, otherwise the page itself. Nothing while src/site.ts names none. */
export function reportsLink(raw: string = SITE.reports): string | undefined {
  const to = raw.trim();
  if (!to) return undefined;
  if (/^https:\/\/\S+$/.test(to)) return to;
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(to)) return `mailto:${to}?subject=${encodeURIComponent(`Mistake on ${SITE.name}`)}`;
  throw new Error(`"reports" in src/site.ts is "${raw}". Use an email address, or a page that starts with https://.`);
}
