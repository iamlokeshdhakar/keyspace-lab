import type { Metadata } from "next";
import { ArchitectureTextScreen } from "@/screens/Architecture";
import "@/styles/architecture.css";

export const metadata: Metadata = { title: "Architecture as text", description: "All components of Redis as plain text, each statement with its source." };
export default function Page() {
  return <ArchitectureTextScreen />;
}
