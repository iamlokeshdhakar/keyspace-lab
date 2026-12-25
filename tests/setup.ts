import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { setReading } from "@/lib/reading";

Element.prototype.scrollIntoView = () => {};
window.scrollTo = () => {};
// jsdom doesn't open dialogs.
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  this.open = false;
};
vi.mock("next/navigation", () => ({ usePathname: () => "/learn", useSelectedLayoutSegment: () => null }));
afterEach(() => {
  cleanup();
  setReading("steps");
  localStorage.clear();
  history.replaceState(null, "", "/");
});

// jsdom has no layout, so nothing ever changes its size.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
