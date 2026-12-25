import { Facts } from "@/components/Facts";
import { MiniMap } from "@/components/architecture/MiniMap";
import { PARTS } from "@/data/architecture/index.ts";
import { meta } from "@/lib/meta";
import { HomeScreen } from "@/screens/Home";

export const metadata = meta("/");
export default function Page() {
  return (
    <>
      <Facts path="/" />
      <HomeScreen map={<MiniMap />} components={PARTS.length} />
    </>
  );
}
