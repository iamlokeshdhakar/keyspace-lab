import type { Metadata } from "next";
import { pathIndex } from "@/lib/path";
import { LearnScreen } from "@/screens/Learn";

export const metadata: Metadata = { title: "The path", description: "Every module and lesson of the Redis course, in the best order. Find a lesson, or start where you are." };
export default function Page() {
  return <LearnScreen index={pathIndex()} />;
}
