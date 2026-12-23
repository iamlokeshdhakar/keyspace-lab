import type { Metadata } from "next";
import { ProjectsScreen } from "@/screens/Lists";

export const metadata: Metadata = { title: "Projects" };
export default function Page() {
  return <ProjectsScreen />;
}
