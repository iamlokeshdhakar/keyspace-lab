import { Facts } from "@/components/Facts";
import { meta } from "@/lib/meta";
import { ArchitectureScreen } from "@/screens/Architecture";
import "@/styles/architecture.css";

export const metadata = meta("/architecture");
export default function Page() {
  return (
    <>
      <Facts path="/architecture" />
      <ArchitectureScreen />
    </>
  );
}
