import { Facts } from "@/components/Facts";
import { meta } from "@/lib/meta";
import { GlossaryScreen } from "@/screens/Glossary";

export const metadata = meta("/glossary");
export default function Page() {
  return (
    <>
      <Facts path="/glossary" />
      <GlossaryScreen />
    </>
  );
}
