import { ProjectPage } from "@/components/ProjectPage";
import { meta } from "@/lib/meta";
import { ShortLinksScreen } from "@/screens/projects/ShortLinks";

export const metadata = meta("/system-design/short-links");
export default function Page() {
  return (
    <ProjectPage id="short-links">
      <ShortLinksScreen />
    </ProjectPage>
  );
}
