import type { Metadata } from "next";
import { Go, PageHead } from "@/components/brand";
export const metadata: Metadata = { title: "Page not found" };
export default function NotFound() {
  return (
    <div className="wrap">
      <PageHead label="404" title="This page does not exist">
        The address may be wrong, or the page may have moved. The list of lessons is a good place to start again.
      </PageHead>
      <Go href="/learn">Open the lessons</Go>
    </div>
  );
}
