import { Facts } from "@/components/Facts";
import { meta } from "@/lib/meta";
import { ProgressScreen } from "@/screens/Progress";

export const metadata = meta("/progress");
export default function Page() {
  return (
    <>
      <Facts path="/progress" />
      <ProgressScreen />
    </>
  );
}
