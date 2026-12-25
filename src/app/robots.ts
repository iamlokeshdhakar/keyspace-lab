import type { MetadataRoute } from "next";
import { origin } from "@/lib/origin";

/** Everything may be read. The one page that isn't for search engines says so itself, in its own robots tag. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" }, sitemap: `${origin()}/sitemap.xml` };
}
