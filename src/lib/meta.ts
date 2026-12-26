import type { Metadata } from "next";
import { SITE } from "@/site";
import { origin } from "./origin";
import { pageInfo, pictureOf } from "./pages";

/** The codes that prove to Google and Bing whose site this is. They stand at the home address, before the opening and after it. */
export const proof = (site: { google: string; bing: string } = SITE) => ({ ...(site.google && { google: site.google }), ...(site.bing && { other: { "msvalidate.01": site.bing } }) });
/** Title, description, address and share tags of one page. Every page file calls it with its own path. */
export function meta(path: string): Metadata {
  const p = pageInfo(path);
  const at = origin();
  const { title, description } = p;
  // Search results have room for about 60 letters. The name of the site stands beside them anyway, so it goes first.
  const named = `${title} | ${SITE.name}`;
  return {
    title: { absolute: named.length > 60 ? title : named },
    description,
    robots: p.hidden ? { index: false, follow: true } : { index: true, follow: true, "max-image-preview": "large" },
    alternates: { canonical: at + path },
    openGraph: { type: "website", locale: "en_US", siteName: SITE.name, title, description, url: at + path, images: [{ url: at + pictureOf(path), width: 1200, height: 630, type: "image/png", alt: `${p.heading[0]}. ${p.heading[1]}` }] },
    twitter: { card: "summary_large_image" },
    ...(path === "/" && { verification: proof() }),
  };
}
