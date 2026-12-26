import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/manrope/index.css";
import "@fontsource-variable/dm-sans/index.css";
import "@fontsource-variable/jetbrains-mono/index.css";
import { Shell, THEME_SCRIPT } from "@/components/Shell";
import { Visits } from "@/components/Visits";
import { origin } from "@/lib/origin";
import { SITE } from "@/site";
import "./globals.css";
import "@/styles/site.css";
import "@/styles/lab.css";
import "@/styles/lesson.css";
import "@/styles/foundations.css";
import "@/styles/compact.css";
import "@/styles/types.css";
import "@/styles/modules.css";
import "@/styles/storage.css";
import "@/styles/performance.css";
import "@/styles/availability.css";
import "@/styles/programming.css";
import "@/styles/operations.css";
import "@/styles/projects.css";

/** Every page brings its own title, description and address, see src/lib/meta.ts. These are for the pages without one, such as "Page not found". */
export const metadata: Metadata = {
  metadataBase: new URL(origin()),
  title: { default: SITE.name, template: `%s | ${SITE.name}` },
  applicationName: SITE.name,
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2eee7" },
    { media: "(prefers-color-scheme: dark)", color: "#20201f" },
  ],
};

/** Vercel sets the first one in a build, unless the project switched that off. The second one comes with Web Analytics. */
const onVercel = Boolean(process.env.VERCEL || process.env.NEXT_PUBLIC_VERCEL_OBSERVABILITY_CLIENT_CONFIG);

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="describedby" type="text/plain" href="/llms.txt" />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <Shell>{children}</Shell>
        {onVercel && <Visits />}
      </body>
    </html>
  );
}
