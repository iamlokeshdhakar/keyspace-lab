/** The name of the site and the addresses around it. Change them here and nowhere else. */
export const SITE = {
  name: "Keyspace Lab",
  /**
   * The address where the site lives. The sitemap, the canonical addresses, the pictures of shared links and llms.txt are all made from it.
   * After a move to another domain, write the new address here, build and deploy again. It starts with https:// and has no path. A wrong one stops the build.
   */
  url: "https://keyspacelab.lokeshdhakar.in",
  /** Names under which the site was public before. Every address there leads to the same page under `url`, for people and for search engines. Only the names, without https://. */
  before: ["keyspace-lab.vercel.app"],
  /**
   * THE OPENING. Until this moment every address of the public site shows the countdown, and then the site opens by itself, without a new build.
   * It is one moment for the whole world: date, time and the distance to UTC, which is +05:30 for India. While it is empty, there is no countdown.
   */
  opens: "2027-01-01T00:00:00+05:30",
  /** The name of that time zone, as the countdown says it. */
  opensZone: "India time",
  /**
   * The code that proves to Google Search Console and Bing Webmaster Tools that the site is yours. They call it "HTML tag" or "meta tag". Only the part inside content="...".
   * It is public anyway, and it stands on the home page only.
   */
  google: "",
  bing: "",
  /** Where a "Report a mistake" link in the foot of every page leads: an email address, or a page that starts with https://. It would be public. While it is empty, there is no such link. */
  reports: "",
  /** The address of Labshelf, the shared homepage of all labs, for example "https://example.com". While it is empty, nothing links to it. */
  home: "",
};
