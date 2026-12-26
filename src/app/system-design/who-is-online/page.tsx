import { ProjectPage } from "@/components/ProjectPage";
import { meta } from "@/lib/meta";
import { OnlineScreen } from "@/screens/projects/Online";

export const metadata = meta("/system-design/who-is-online");
export default function Page() {
  return (
    <ProjectPage id="who-is-online">
      <OnlineScreen />
    </ProjectPage>
  );
}
