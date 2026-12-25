import { Facts } from "@/components/Facts";
import { meta } from "@/lib/meta";
import { ProjectsScreen } from "@/screens/Lists";

export const metadata = meta("/system-design");
export default function Page() {
  return (
    <>
      <Facts path="/system-design" />
      <ProjectsScreen />
    </>
  );
}
