import { Facts } from "@/components/Facts";
import { meta } from "@/lib/meta";
import { ChallengesScreen } from "@/screens/Lists";

export const metadata = meta("/challenges");
export default function Page() {
  return (
    <>
      <Facts path="/challenges" />
      <ChallengesScreen />
    </>
  );
}
