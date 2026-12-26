import { ProjectPage } from "@/components/ProjectPage";
import { meta } from "@/lib/meta";
import { ServiceMessagesScreen } from "@/screens/projects/ServiceMessages";

export const metadata = meta("/system-design/service-messages");
export default function Page() {
  return (
    <ProjectPage id="service-messages">
      <ServiceMessagesScreen />
    </ProjectPage>
  );
}
