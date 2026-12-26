import { ProjectPage } from "@/components/ProjectPage";
import { meta } from "@/lib/meta";
import { LeaderboardScreen } from "@/screens/projects/Leaderboard";

export const metadata = meta("/system-design/leaderboard");
export default function Page() {
  return (
    <ProjectPage id="leaderboard">
      <LeaderboardScreen />
    </ProjectPage>
  );
}
