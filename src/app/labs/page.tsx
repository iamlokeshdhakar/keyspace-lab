import { Facts } from "@/components/Facts";
import { meta } from "@/lib/meta";
import { LabsScreen } from "@/screens/Lists";

export const metadata = meta("/labs");
export default function Page() {
  return (
    <>
      <Facts path="/labs" />
      <LabsScreen />
    </>
  );
}
