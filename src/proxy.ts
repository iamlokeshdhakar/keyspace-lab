import { NextResponse, type NextRequest } from "next/server";
import { answer, LOOK, opening } from "@/lib/opening";
import { WORD } from "@/look";
import { SITE } from "@/site";

/**
 * Runs on the server before every page. Until the opening it answers with the countdown, by the clock of the server.
 * After the opening it lets everything through. Then it can go: docs/HOSTING.md says which files to delete.
 */
export function proxy(req: NextRequest) {
  const url = req.nextUrl;
  const a = answer({ path: url.pathname, host: req.headers.get("host") ?? "", now: Date.now(), asked: url.searchParams.get("look"), cookie: req.cookies.get(LOOK)?.value, word: WORD });
  const fresh = { "cache-control": "private, no-store" };
  switch (a.what) {
    case "site": {
      const res = NextResponse.next();
      if (a.hidden) res.headers.set("x-robots-tag", "noindex");
      return res;
    }
    case "countdown": {
      const to = url.clone();
      to.pathname = "/opening";
      to.search = "";
      return NextResponse.rewrite(to, { headers: { ...fresh, ...(a.hidden ? { "x-robots-tag": "noindex" } : { link: `<${new URL("/", SITE.url).href}>; rel="canonical"` }) } });
    }
    case "clock":
      return NextResponse.json({ now: a.now, opens: opening() ?? 0 }, { headers: { ...fresh, "x-robots-tag": "noindex" } });
    case "robots":
      return new NextResponse("User-Agent: *\nAllow: /\n", { headers: { ...fresh, "content-type": "text/plain" } });
    case "nothing":
      return new NextResponse("Not here before the opening.\n", { status: 404, headers: { ...fresh, "content-type": "text/plain", "x-robots-tag": "noindex" } });
    case "home":
      return go(req, "/", fresh);
    case "look": {
      url.searchParams.delete("look");
      const res = go(req, `${url.pathname}${url.search}`, fresh);
      if (a.on) res.cookies.set(LOOK, WORD, { httpOnly: true, sameSite: "lax", secure: secure(req), path: "/", expires: new Date(opening()!) });
      else res.cookies.delete(LOOK);
      return res;
    }
  }
}
const secure = (req: NextRequest) => (req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol).startsWith("https");
/** To another address on the host that was asked for. */
const go = (req: NextRequest, to: string, headers: Record<string, string>) => NextResponse.redirect(`http${secure(req) ? "s" : ""}://${req.headers.get("host") ?? req.nextUrl.host}${to}`, { status: 307, headers });

export const config = { matcher: ["/((?!_next/|_vercel/).*)"] };
