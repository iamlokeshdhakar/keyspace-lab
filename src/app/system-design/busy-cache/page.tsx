import { ProjectPage } from "@/components/ProjectPage";
import { meta } from "@/lib/meta";
import { BusyCacheScreen } from "@/screens/projects/BusyCache";

export const metadata = meta("/system-design/busy-cache");
export default function Page() {
  return (
    <ProjectPage id="busy-cache">
      <BusyCacheScreen />
    </ProjectPage>
  );
}
