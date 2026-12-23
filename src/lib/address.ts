/** The step of a lesson lives in the address, so that it can be linked and the back button walks through the steps. */
const MOVED = "lesson-step";

/** The part after # in the address of this lesson, or nothing. While the browser changes pages, the old address doesn't count. */
export function stepInAddress(lesson: string): string {
  if (location.pathname.replace(/\/$/, "").split("/").pop() !== lesson) return "";
  try {
    return decodeURIComponent(location.hash.slice(1));
  } catch {
    return "";
  }
}
export function watchAddress(cb: () => void): () => void {
  const on = ["popstate", "hashchange", MOVED];
  on.forEach((e) => window.addEventListener(e, cb));
  return () => on.forEach((e) => window.removeEventListener(e, cb));
}
/** `quietly` changes the address without a new entry for the back button. */
export function goToStep(lesson: string, step: string, quietly = false): void {
  if (stepInAddress(lesson) !== step) {
    const url = `${location.pathname}${location.search}${step ? `#${step}` : ""}`;
    if (quietly) window.history.replaceState(null, "", url);
    else window.history.pushState(null, "", url);
  }
  window.dispatchEvent(new Event(MOVED));
}
