import type { Metadata } from "next";
import { ChallengesScreen } from "@/screens/Lists";

export const metadata: Metadata = { title: "Challenges" };
export default function Page() {
  return <ChallengesScreen />;
}
