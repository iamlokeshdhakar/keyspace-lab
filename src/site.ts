/** The name of the site and the addresses around it. Change them here and nowhere else. */
export const SITE = {
  name: "Keyspace Lab",
  /**
   * The address where the site lives. The sitemap, the canonical addresses, the pictures of shared links and llms.txt are all made from it.
   * After a move to another domain, write the new address here, build and deploy again. It starts with https:// and has no path. A wrong one stops the build.
   */
  url: "https://keyspace-lab.vercel.app",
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
