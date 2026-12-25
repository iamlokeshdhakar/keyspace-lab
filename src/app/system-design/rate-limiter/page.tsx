import { Facts } from "@/components/Facts";
import { meta } from "@/lib/meta";
import { RateLimiterScreen } from "@/screens/RateLimiter";

export const metadata = meta("/system-design/rate-limiter");
export default function Page() {
  return (
    <>
      <Facts path="/system-design/rate-limiter" />
      <RateLimiterScreen />
    </>
  );
}
