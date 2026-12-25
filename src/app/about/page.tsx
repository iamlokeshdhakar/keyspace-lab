import { Facts } from "@/components/Facts";
import { meta } from "@/lib/meta";
import { AboutScreen } from "@/screens/About";

export const metadata = meta("/about");
export default function Page() {
  return (
    <>
      <Facts path="/about" />
      <AboutScreen />
    </>
  );
}
