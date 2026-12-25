import { SITE } from "../site";

/** The rules that lead the old names of the site to the new one: the same page, the same words after "?", and for good. Other names, such as Vercel's addresses for a preview, stay as they are. */
export const moved = (url: string = SITE.url, before: readonly string[] = SITE.before) =>
  before
    .filter((name) => name !== new URL(url).host)
    .map((name) => ({ source: "/:path*", has: [{ type: "host" as const, value: name.replaceAll(".", "\\.") }], destination: `${new URL(url).origin}/:path*`, permanent: true }));
