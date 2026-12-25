import type { MetadataRoute } from "next";
import { pageInfo } from "@/lib/pages";
import { SITE } from "@/site";

/** For people who put the site on the home screen of a phone. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: SITE.name,
    short_name: "Keyspace",
    description: pageInfo("/").description,
    start_url: "/",
    display: "minimal-ui",
    background_color: "#f2eee7",
    theme_color: "#f2eee7",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
