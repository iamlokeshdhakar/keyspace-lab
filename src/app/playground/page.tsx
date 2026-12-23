import type { Metadata } from "next";
import { PlaygroundScreen } from "@/screens/Lists";

export const metadata: Metadata = { title: "Playground" };
export default function Page() {
  return <PlaygroundScreen />;
}
