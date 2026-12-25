import type { NextConfig } from "next";
import { moved } from "./src/lib/moved";

/** The site needs no camera, no place and no frame on another site. These lines tell the browser so. */
const headers = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'" },
];

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  redirects: async () => moved(),
  headers: async () => [{ source: "/:path*", headers }],
};
export default config;
