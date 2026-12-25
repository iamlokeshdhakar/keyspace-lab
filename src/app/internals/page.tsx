import { Facts } from "@/components/Facts";
import { content } from "@/lib/content";
import { meta } from "@/lib/meta";
import { InternalsScreen } from "@/screens/Lists";

export const metadata = meta("/internals");
export default function Page() {
  return (
    <>
      <Facts path="/internals" />
      <InternalsScreen atlas={content.atlas} baseline={content.baseline} />
    </>
  );
}
