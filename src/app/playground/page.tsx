import { Facts } from "@/components/Facts";
import { meta } from "@/lib/meta";
import { PlaygroundScreen } from "@/screens/Lists";

export const metadata = meta("/playground");
export default function Page() {
  return (
    <>
      <Facts path="/playground" />
      <PlaygroundScreen />
    </>
  );
}
