"use client";
import Link from "next/link";
import { Component, Suspense, lazy, useSyncExternalStore, type ReactNode } from "react";

/** The explorer and its texts are loaded here, and only here. The page around it works without them. */
const Explorer = lazy(() => import("./Explorer"));
const Instead = ({ why }: { why: string }) => (
  <p className="arch-wait">
    <span>
      {why} All of its texts are also on the page <Link href="/architecture/text">Architecture as text</Link>.
    </span>
  </p>
);
class Catch extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <Instead why="The diagram could not be loaded." /> : this.props.children;
  }
}
const Wait = () => (
  <div className="arch-wait" role="status">
    Loading the diagram.
  </div>
);
const never = () => () => {};
export function Stage() {
  const here = useSyncExternalStore(never, () => true, () => false);
  return (
    <>
      <noscript>
        <Instead why="The diagram needs JavaScript." />
      </noscript>
      {here ? (
        <Catch>
          <Suspense fallback={<Wait />}>
            <Explorer />
          </Suspense>
        </Catch>
      ) : (
        <Wait />
      )}
    </>
  );
}
