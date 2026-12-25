"use client";
import { PageHead } from "@/components/brand";
import { Btn } from "@/components/ui";
import { clearProgress } from "@/lib/progress";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="wrap page">
      <PageHead label="Error" title="This page stopped working">
        Something on this page went wrong. Your saved progress is still in this browser. Try again first. If the page keeps failing, the saved progress may be damaged, and removing it can help.
      </PageHead>
      <div className="row">
        <Btn kind="primary" onClick={reset}>
          Try again
        </Btn>
        <Btn onClick={() => (clearProgress(), reset())}>Remove my saved progress and try again</Btn>
      </div>
    </div>
  );
}
