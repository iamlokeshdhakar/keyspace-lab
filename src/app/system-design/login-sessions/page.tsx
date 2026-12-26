import { ProjectPage } from "@/components/ProjectPage";
import { meta } from "@/lib/meta";
import { SessionsScreen } from "@/screens/projects/Sessions";

export const metadata = meta("/system-design/login-sessions");
export default function Page() {
  return (
    <ProjectPage id="login-sessions">
      <SessionsScreen />
    </ProjectPage>
  );
}
