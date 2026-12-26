import { ProjectPage } from "@/components/ProjectPage";
import { meta } from "@/lib/meta";
import { VisitorCounterScreen } from "@/screens/projects/VisitorCounter";

export const metadata = meta("/system-design/visitor-counter");
export default function Page() {
  return (
    <ProjectPage id="visitor-counter">
      <VisitorCounterScreen />
    </ProjectPage>
  );
}
