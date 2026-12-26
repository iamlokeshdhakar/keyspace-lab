import { ProjectPage } from "@/components/ProjectPage";
import { meta } from "@/lib/meta";
import { CorrectCacheScreen } from "@/screens/projects/CorrectCache";

export const metadata = meta("/system-design/correct-cache");
export default function Page() {
  return (
    <ProjectPage id="correct-cache">
      <CorrectCacheScreen />
    </ProjectPage>
  );
}
