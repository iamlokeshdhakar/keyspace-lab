import type { Metadata } from "next";
import { content } from "@/lib/content";
import { InternalsScreen } from "@/screens/Lists";

export const metadata: Metadata = { title: "Source code map" };
export default function Page() {
  return <InternalsScreen atlas={content.atlas} baseline={content.baseline} />;
}
