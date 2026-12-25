import { Facts } from "@/components/Facts";
import { meta } from "@/lib/meta";
import { ArchitectureTextScreen } from "@/screens/Architecture";
import "@/styles/architecture.css";

export const metadata = meta("/architecture/text");
export default function Page() {
  return (
    <>
      <Facts path="/architecture/text" />
      <ArchitectureTextScreen />
    </>
  );
}
