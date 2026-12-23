import type { Metadata } from "next";
import { RateLimiterScreen } from "@/screens/RateLimiter";

export const metadata: Metadata = { title: "Build a rate limiter" };
export default function Page() {
  return <RateLimiterScreen />;
}
