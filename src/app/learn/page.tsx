import type { Metadata } from "next";
import { LearnScreen } from "@/screens/Learn";

export const metadata: Metadata = { title: "All lessons" };
export default function Page() {
  return <LearnScreen />;
}
