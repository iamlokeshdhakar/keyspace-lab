import { MiniMap } from "@/components/architecture/MiniMap";
import { PARTS } from "@/data/architecture/index.ts";
import { HomeScreen } from "@/screens/Home";
export default function Page() {
  return <HomeScreen map={<MiniMap />} components={PARTS.length} />;
}
