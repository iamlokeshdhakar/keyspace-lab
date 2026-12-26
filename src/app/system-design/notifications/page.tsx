import { ProjectPage } from "@/components/ProjectPage";
import { meta } from "@/lib/meta";
import { NotificationsScreen } from "@/screens/projects/Notifications";

export const metadata = meta("/system-design/notifications");
export default function Page() {
  return (
    <ProjectPage id="notifications">
      <NotificationsScreen />
    </ProjectPage>
  );
}
