"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { BASELINE } from "@/engine/redis";
import { lessonContext } from "@/data/curriculum";
import { SITE } from "@/site";
import { Go, two } from "./brand";

export const NAV = [
  ["/learn", "Lessons"],
  ["/labs", "Labs"],
  ["/challenges", "Challenges"],
  ["/playground", "Playground"],
  ["/system-design", "Projects"],
  ["/reference", "Look up a command"],
  ["/glossary", "Word list"],
  ["/internals", "Source code map"],
  ["/progress", "My progress"],
  ["/about", "About this site"],
] as const;

/**
 * Runs before the first paint: says that scripts work, and sets the theme, so that the page never flashes the wrong one.
 * All labs of the family keep the theme under "lab-theme". A choice under the older name moves there.
 */
export const THEME_SCRIPT = `var d=document.documentElement;d.classList.add("js");try{var s=localStorage,t=s.getItem("lab-theme"),o=s.getItem("keyspace-lab:theme");if(o){t=t||o;s.setItem("lab-theme",t);s.removeItem("keyspace-lab:theme")}}catch(e){}d.dataset.theme=t==="dark"||t==="light"?t:matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"`;

function watchTheme(cb: () => void) {
  const o = new MutationObserver(cb);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => o.disconnect();
}
/** The light and dark switch. It stands at the top of every page. CSS draws its state from data-theme, so it is right before React starts. */
export function ThemeSwitch() {
  const dark = useSyncExternalStore(watchTheme, () => document.documentElement.dataset.theme === "dark", () => false);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Dark theme"
      title={dark ? "Change to light" : "Change to dark"}
      className="theme-switch"
      onClick={() => {
        const next = dark ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem("lab-theme", next);
        } catch {
          // Storage is blocked: the theme lasts until the page closes.
        }
      }}
    >
      <span className="track" aria-hidden>
        <svg className="sun" width="16" height="16" viewBox="0 0 16 16">
          <circle cx="8" cy="8" r="3" fill="currentColor" />
          <path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.5 1.5M11.5 11.5L13 13M13 3l-1.5 1.5M4.5 11.5L3 13" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        <svg className="moon" width="16" height="16" viewBox="0 0 16 16">
          <path d="M13.2 10A5.8 5.8 0 0 1 6 2.8a5.8 5.8 0 1 0 7.2 7.2z" fill="currentColor" />
        </svg>
      </span>
    </button>
  );
}

export function Logo({ onClick }: { onClick?: () => void }) {
  return (
    <Link href="/" className="logo" onClick={onClick} aria-label="Keyspace Lab, home">
      keyspace<span className="stop">.</span>
    </Link>
  );
}

const here = (path: string, href: string) => (path === href || path.startsWith(`${href}/`) ? "page" : undefined);

function MenuButton({ open, toggle }: { open: boolean; toggle: () => void }) {
  return (
    <button type="button" className="menu-btn" aria-expanded={open} aria-controls="menu" aria-label={open ? "Close the menu" : "Open the menu"} onClick={toggle}>
      <svg width="26" height="18" viewBox="0 0 26 18" aria-hidden>
        <path d={open ? "M5 2l16 14M21 2L5 16" : "M1 5h24M9 13h16"} stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </button>
  );
}
function MenuCard({ open, close, path }: { open: boolean; close: () => void; path: string }) {
  const card = useRef<HTMLDivElement>(null);
  const shut = useRef(close);
  useEffect(() => {
    shut.current = close;
  });
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const scroll = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    card.current?.querySelector<HTMLElement>("button")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") return shut.current();
      if (e.key !== "Tab" || !card.current) return;
      // Tab stays inside the menu while it is open.
      const all = [...card.current.querySelectorAll<HTMLElement>("a, button")];
      const edge = e.shiftKey ? all[0] : all[all.length - 1];
      if (document.activeElement === edge || !card.current.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? all[all.length - 1] : all[0]).focus();
      }
    };
    const press = (e: PointerEvent) => {
      if (!card.current?.contains(e.target as Node)) shut.current();
    };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", press);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", press);
      document.body.style.overflow = scroll;
      before?.focus?.();
    };
  }, [open]);
  return (
    <div id="menu" ref={card} role="dialog" aria-modal={open} aria-label="Menu" className={`menu-card ${open ? "open" : ""}`}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="label">Menu</span>
        <MenuButton open toggle={close} />
      </div>
      <nav aria-label="All pages">
        <ul className="menu-list">
          {NAV.map(([href, label], i) => (
            <li key={href}>
              <Link href={href} aria-current={here(path, href)} onClick={close}>
                {label}
                <span aria-hidden>{two(i + 1)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {SITE.home && (
        <p>
          <a href={SITE.home}>All labs</a>
        </p>
      )}
    </div>
  );
}
/** The menu button with its card. The menu belongs to the page it was opened on, so going back closes it too. */
export function Menu() {
  const path = usePathname() ?? "/";
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  return (
    <>
      <MenuButton open={open} toggle={() => setOpenOn(open ? null : path)} />
      <MenuCard open={open} close={() => setOpenOn(null)} path={path} />
    </>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname() ?? "/";
  const skip = (
    <button type="button" className="skip" onClick={() => document.getElementById("content")?.focus()}>
      Skip the menu
    </button>
  );
  if (path === "/")
    return (
      <>
        {skip}
        <header className="float">
          <Logo />
          <nav aria-label="Main">
            {NAV.slice(0, 5).map(([href, label]) => (
              <Link key={href} href={href}>
                {label}
              </Link>
            ))}
          </nav>
          <ThemeSwitch />
          <Go href="/learn">Start learning</Go>
          <Menu />
        </header>
        <main id="content" tabIndex={-1} style={{ outline: "none" }}>
          {children}
        </main>
      </>
    );
  // A lesson brings its own bar and its own way on, so nothing stands beside it.
  if (path.startsWith("/learn/") && lessonContext(path.slice(7).replace(/\/$/, "")))
    return (
      <>
        {skip}
        <main id="content" tabIndex={-1} style={{ outline: "none" }}>
          {children}
        </main>
      </>
    );
  return (
    <>
      {skip}
      <div className="app">
        <header className="phone-bar">
          <Logo />
          <ThemeSwitch />
          <Menu />
        </header>
        <div className="sidebar">
          <div className="side-top">
            <Logo />
            <ThemeSwitch />
          </div>
          <nav aria-label="Main">
            <ul className="side-nav">
              {NAV.map(([href, label]) => (
                <li key={href}>
                  <Link href={href} aria-current={here(path, href)}>
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <div>
          <main id="content" tabIndex={-1} className="app-main">
            {children}
          </main>
          <footer className="foot wrap">
            <div className="in">
              <p>This is an independent learning project. Redis Ltd. did not make it and does not support it. Redis is a trademark of Redis Ltd.</p>
              <p>
                Free to use, with no sign-up. The lessons describe Redis {BASELINE}. <Link href="/about">How the facts were checked</Link>
                {SITE.home && (
                  <>
                    {" "}
                    <a href={SITE.home}>All labs</a>
                  </>
                )}
              </p>
            </div>
          </footer>
        </div>
      </div>
    </>
  );
}
