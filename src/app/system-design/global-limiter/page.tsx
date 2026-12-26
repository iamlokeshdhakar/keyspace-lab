import { ProjectPage } from "@/components/ProjectPage";
import { meta } from "@/lib/meta";
import { GlobalLimiterScreen } from "@/screens/projects/GlobalLimiter";

export const metadata = meta("/system-design/global-limiter");
export default function Page() {
  return (
    <ProjectPage id="global-limiter">
      <GlobalLimiterScreen />
    </ProjectPage>
  );
}
