"use client";
import { Analytics } from "@vercel/analytics/next";
import { useSyncExternalStore } from "react";

const HOME = /^(localhost|127\.0\.0\.1|\[::1\])$/;
const counts = () => !HOME.test(location.hostname);

/** Only the address of the page, without anything after ? or #. */
export const plain = <T extends { url: string }>(event: T): T => ({ ...event, url: event.url.split(/[?#]/)[0] });

/**
 * Counts page views and visitors with Vercel Web Analytics, without cookies and without custom events.
 * The layout adds it only to a build on Vercel. On your own computer nothing is loaded.
 */
export function Visits() {
  return useSyncExternalStore(() => () => {}, counts, () => false) ? <Analytics mode="production" beforeSend={plain} /> : null;
}
