import { ProjectPage } from "@/components/ProjectPage";
import { meta } from "@/lib/meta";
import { JobQueueScreen } from "@/screens/projects/JobQueue";

export const metadata = meta("/system-design/job-queue");
export default function Page() {
  return (
    <ProjectPage id="job-queue">
      <JobQueueScreen />
    </ProjectPage>
  );
}
