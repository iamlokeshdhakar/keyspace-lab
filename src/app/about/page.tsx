import type { Metadata } from "next";
import { AboutScreen } from "@/screens/About";

export const metadata: Metadata = { title: "About this site" };
export default function Page() {
  return <AboutScreen />;
}
