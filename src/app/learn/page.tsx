import { Facts } from "@/components/Facts";
import { meta } from "@/lib/meta";
import { pathIndex } from "@/lib/path";
import { LearnScreen } from "@/screens/Learn";

export const metadata = meta("/learn");
export default function Page() {
  return (
    <>
      <Facts path="/learn" />
      <LearnScreen index={pathIndex()} />
    </>
  );
}
