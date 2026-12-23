import type { Metadata } from "next";
import { GlossaryScreen } from "@/screens/Glossary";
export const metadata: Metadata = { title: "Word list", description: "The technical words of the Redis course, explained in plain English with examples." };
export default function Page() {
  return <GlossaryScreen />;
}
