import type { Metadata } from "next";
import { LabsScreen } from "@/screens/Lists";

export const metadata: Metadata = { title: "Labs" };
export default function Page() {
  return <LabsScreen />;
}
