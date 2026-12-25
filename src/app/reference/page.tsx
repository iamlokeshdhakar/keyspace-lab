import { Facts } from "@/components/Facts";
import { meta } from "@/lib/meta";
import { ReferenceScreen } from "@/screens/Reference";

export const metadata = meta("/reference");
export default function Page() {
  return (
    <>
      <Facts path="/reference" />
      <ReferenceScreen />
    </>
  );
}
