import type { Metadata } from "next";
import { ArchitectureScreen } from "@/screens/Architecture";
import "@/styles/architecture.css";

export const metadata: Metadata = { title: "Architecture of Redis", description: "Explore how Redis works inside: nine interactive views and 92 components, each statement with its source." };
export default function Page() {
  return <ArchitectureScreen />;
}
