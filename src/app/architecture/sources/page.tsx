import type { Metadata } from "next";
import { ArchitectureSourcesScreen } from "@/screens/Architecture";
import "@/styles/architecture.css";

export const metadata: Metadata = { title: "Sources of the architecture", description: "Every page of the Redis documentation and every file of its source code behind the architecture section." };
export default function Page() {
  return <ArchitectureSourcesScreen />;
}
