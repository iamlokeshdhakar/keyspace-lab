import { ProjectPage } from "@/components/ProjectPage";
import { meta } from "@/lib/meta";
import { RateLimiterScreen } from "@/screens/RateLimiter";

export const metadata = meta("/system-design/rate-limiter");
export default function Page() {
  return (
    <ProjectPage id="rate-limiter">
      <RateLimiterScreen />
    </ProjectPage>
  );
}
