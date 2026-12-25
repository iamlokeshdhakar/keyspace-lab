import { origin } from "@/lib/origin";
import { pageInfo, pictureOf } from "@/lib/pages";
import { SITE } from "@/site";

/**
 * Facts about the page for machines (schema.org, JSON-LD). Google reads two parts of it: the name of the site, and the way to the page.
 * Never add an author, a rating, a price or a date here that nobody has stated.
 */
export function structured(path: string) {
  const at = origin();
  const p = pageInfo(path);
  const here = at + path;
  const site = `${at}/#site`;
  const learning = { lesson: "Lesson", lab: "Interactive lab", module: "Module" }[p.kind as string];
  const steps = [{ name: SITE.name, path: "/" }, ...p.above, { name: p.name, path }];
  const home = path === "/";
  return {
    "@context": "https://schema.org",
    "@graph": [
      ...(home ? [{ "@type": "WebSite", "@id": site, name: SITE.name, alternateName: ["Keyspace", new URL(at).hostname], url: here, description: p.description, inLanguage: "en" }] : []),
      {
        "@type": learning ? ["WebPage", "LearningResource"] : "WebPage",
        "@id": here,
        url: here,
        name: p.title,
        description: p.description,
        inLanguage: "en",
        isPartOf: { "@id": site },
        primaryImageOfPage: { "@type": "ImageObject", url: at + pictureOf(path), width: 1200, height: 630 },
        ...(!home && { breadcrumb: { "@id": `${here}#way` } }),
        ...(learning && { learningResourceType: learning, educationalLevel: p.audience, isAccessibleForFree: true, about: { "@type": "Thing", name: "Redis", url: "https://redis.io/" } }),
        ...(p.teaches && { teaches: p.teaches }),
      },
      ...(home ? [] : [{ "@type": "BreadcrumbList", "@id": `${here}#way`, itemListElement: steps.map((s, i) => ({ "@type": "ListItem", position: i + 1, name: s.name, item: at + s.path })) }]),
    ],
  };
}
export function Facts({ path }: { path: string }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structured(path)).replace(/</g, "\\u003c") }} />;
}
