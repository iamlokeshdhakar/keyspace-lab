import { ProjectPage } from "@/components/ProjectPage";
import { meta } from "@/lib/meta";
import { LocksScreen } from "@/screens/projects/Locks";

export const metadata = meta("/system-design/locks");
export default function Page() {
  return (
    <ProjectPage id="locks">
      <LocksScreen />
    </ProjectPage>
  );
}
