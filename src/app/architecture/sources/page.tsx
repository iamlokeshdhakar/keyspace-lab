import { Facts } from "@/components/Facts";
import { meta } from "@/lib/meta";
import { ArchitectureSourcesScreen } from "@/screens/Architecture";
import "@/styles/architecture.css";

export const metadata = meta("/architecture/sources");
export default function Page() {
  return (
    <>
      <Facts path="/architecture/sources" />
      <ArchitectureSourcesScreen />
    </>
  );
}
