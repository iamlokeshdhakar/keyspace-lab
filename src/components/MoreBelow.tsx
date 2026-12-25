"use client";
import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { calm, freeView } from "@/lib/view";

/** What a person can see changing: words, and things that light up. A button that looks pressed says nothing new. */
const partOf = (n: Node): Element | null => {
  const e = n instanceof Element ? n : n.parentElement;
  return !e || e.closest(".sr, [hidden], button, label, [data-follows]") ? null : e;
};

/**
 * After a press in a lab, the results can change below the edge of the screen. Then a small button says so and leads there.
 * The list of what happened counts only when nothing else on the screen has changed, because it gets a line at almost every press.
 */
export function MoreBelow({ lab }: { lab: RefObject<HTMLElement | null> }) {
  const [to, setTo] = useState<Element | null>(null);
  useEffect(() => {
    const el = lab.current;
    if (!el || typeof MutationObserver !== "function") return;
    let changed = new Set<Element>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const eye = new MutationObserver((list) => {
      for (const m of list) for (const n of m.type === "childList" && m.addedNodes.length ? m.addedNodes : [m.target]) {
        const e = partOf(n);
        if (e) changed.add(e);
      }
    });
    const look = () => {
      eye.disconnect();
      const { top, bottom } = freeView();
      const all = [...changed].filter((e) => e.isConnected).map((e) => ({ e, at: e.getBoundingClientRect(), told: !!e.closest(".log") }));
      const low = (told: boolean) => all.filter((x) => x.told === told && x.at.top > bottom - 24).sort((a, b) => a.at.top - b.at.top)[0]?.e;
      const seen = all.some((x) => !x.told && x.at.bottom > top && x.at.top <= bottom - 24);
      setTo(low(false) ?? (seen ? null : low(true)) ?? null);
    };
    const press = (e: Event) => {
      if (!(e.target as Element).closest?.("button, select, input, a")) return;
      clearTimeout(timer);
      changed = new Set();
      setTo(null);
      eye.observe(el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class"] });
      timer = setTimeout(look, 250);
    };
    el.addEventListener("click", press, true);
    el.addEventListener("change", press, true);
    return () => {
      clearTimeout(timer);
      eye.disconnect();
      el.removeEventListener("click", press, true);
      el.removeEventListener("change", press, true);
    };
  }, [lab]);
  useEffect(() => {
    if (!to) return;
    const seen = () => {
      if (!to.isConnected || to.getBoundingClientRect().top < freeView().bottom - 24) setTo(null);
    };
    addEventListener("scroll", seen, { passive: true });
    return () => removeEventListener("scroll", seen);
  }, [to]);
  if (!to) return null;
  return createPortal(
    <button type="button" className="btn primary more-below" onClick={() => to.scrollIntoView({ block: "center", behavior: calm() ? "auto" : "smooth" })}>
      More changed below <span aria-hidden>↓</span>
    </button>,
    document.body,
  );
}
