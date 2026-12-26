import type { Metadata } from "next";
import { Countdown } from "@/components/Countdown";
import { CHALLENGES } from "@/data/challenges";
import { LABS } from "@/data/labs";
import { READY_LESSONS } from "@/data/curriculum";
import { PROJECTS } from "@/data/projects";
import { opening, openingDay, openingTime } from "@/lib/opening";
import { proof } from "@/lib/meta";
import { origin } from "@/lib/origin";
import { OPENING, pictureOf } from "@/lib/pages";
import { SITE } from "@/site";
import "@/styles/opening.css";

const at = origin();
/** Every address shows this page before the opening. The home page may already be listed by search engines, the others say "noindex". src/proxy.ts sends that, and also the main address of the home page. */
export const metadata: Metadata = {
  title: { absolute: OPENING.title },
  description: OPENING.description,
  verification: proof(),
  openGraph: { type: "website", locale: "en_US", siteName: SITE.name, title: OPENING.title, description: OPENING.description, url: `${at}/`, images: [{ url: at + pictureOf(OPENING.path), width: 1200, height: 630, type: "image/png", alt: `${OPENING.heading[0]}. ${OPENING.heading[1]}` }] },
  twitter: { card: "summary_large_image" },
};
/** Tells search engines the name of the site before it is open. */
const site = { "@context": "https://schema.org", "@type": "WebSite", "@id": `${at}/#site`, name: SITE.name, url: `${at}/`, description: OPENING.description, inLanguage: "en" };
export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(site).replace(/</g, "\\u003c") }} />
      <Countdown at={opening() ?? 0} day={openingDay()} time={openingTime()} inside={`${READY_LESSONS.length} short lessons, ${LABS.length} labs, ${CHALLENGES.length} exercises and ${PROJECTS.length} projects`} />
    </>
  );
}
