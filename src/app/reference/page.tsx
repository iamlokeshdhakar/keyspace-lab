import type { Metadata } from "next";
import { ReferenceScreen } from "@/screens/Reference";

export const metadata: Metadata = { title: "Look up a command" };
export default function Page() {
  return <ReferenceScreen />;
}
