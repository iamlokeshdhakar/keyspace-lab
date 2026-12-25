/** The part of the window that nothing covers: below the menu bar, and above the step bar of a lesson. */
export function freeView(): { top: number; bottom: number } {
  const bar = document.querySelector(".lesson-bar, header.float")?.getBoundingClientRect().bottom ?? 0;
  const dock = document.querySelector(".dock")?.getBoundingClientRect().top || innerHeight;
  return { top: Math.max(0, bar), bottom: Math.min(innerHeight, dock) };
}
export const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
