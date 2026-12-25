import type { MetadataRoute } from "next";
import { origin } from "@/lib/origin";
import { allPages } from "@/lib/pages";

/** Addresses only. Search engines ignore the other fields unless they are always true, and nobody keeps a date for each page. */
export default function sitemap(): MetadataRoute.Sitemap {
  return allPages().filter((p) => !p.hidden).map((p) => ({ url: origin() + p.path }));
}
