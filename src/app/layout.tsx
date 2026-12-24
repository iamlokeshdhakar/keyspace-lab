import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/manrope/index.css";
import "@fontsource-variable/dm-sans/index.css";
import "@fontsource-variable/jetbrains-mono/index.css";
import { Shell, THEME_SCRIPT } from "@/components/Shell";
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

export const metadata: Metadata = {
  title: { default: "Keyspace Lab: a free, hands-on Redis course", template: "%s | Keyspace Lab" },
  description: "Learn Redis by trying it. A free course in plain English with short lessons, experiments and exercises that run in your browser. No sign-up and nothing to install.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
