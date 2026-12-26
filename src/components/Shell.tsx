"use client";
import { resumeAt, started } from "@/lib/resume";
import Link from "next/link";
import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { BASELINE } from "@/engine/redis";
import { lessonContext } from "@/data/curriculum";
import { useProgress } from "@/lib/progress";
import { reportsLink } from "@/lib/origin";
import { SITE } from "@/site";
import { ArrowLink, Go, two } from "./brand";

/** Every page, for the menu and the foot of the site. */
export const NAV = [
  ["/learn", "Path"],
  ["/labs", "Labs"],
  ["/architecture", "Architecture"],
  ["/system-design", "Projects"],
  ["/challenges", "Challenges"],
  ["/reference", "Look up a command"],
  ["/playground", "Playground"],
  ["/glossary", "Word list"],
  ["/internals", "Source code map"],
  ["/progress", "My progress"],
  ["/about", "About this site"],
] as const;
/** The places in the bar at the top. The rest is one press away, in the menu. */
const MAIN = NAV.slice(0, 5);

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
      {/* A circle, half filled. The side that is filled changes with the theme. */}
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
        <circle cx="9" cy="9" r="7.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M9 1.75a7.25 7.25 0 0 1 0 14.5z" fill="currentColor" />
      </svg>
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

const here = (path: string, href: string) => (path === href || path.startsWith(`${href}/`) || (href === "/learn" && path.startsWith("/modules/")) ? "page" : undefined);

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

/** Start, or go back to where the reader was. */
function Resume() {
  const p = useProgress();
  const to = resumeAt(p);
  return <Go href={to ? `/learn/${to.id}` : "/learn"}>{started(p) ? "Continue" : "Start"}</Go>;
}

function Foot() {
  const reports = reportsLink();
  return (
    <footer className="foot dark">
      <div className="foot-in">
        <div className="foot-row">
          <Logo />
          <nav aria-label="All pages, at the end">
            {NAV.map(([href, label]) => (
              <ArrowLink key={href} href={href}>
                {label}
              </ArrowLink>
            ))}
            {SITE.home && <a href={SITE.home}>All labs</a>}
          </nav>
        </div>
        <div className="foot-row line">
          <p>
            About Redis {BASELINE}, from the official docs and the source code. An independent learning project: Redis Ltd. did not make it and does not support it. Redis is a trademark of Redis Ltd. <Link href="/about">Where the facts come from</Link>. <Link href="/about#your-data">What the site knows about you</Link>.{reports && (
              <>
                {" "}
                <a href={reports}>Report a mistake</a>.
              </>
            )}
          </p>
          <button type="button" className="btn quiet" onClick={() => window.scrollTo({ top: 0 })}>
            Back to top ↑
          </button>
        </div>
      </div>
    </footer>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname() ?? "/";
  // A lesson brings its own bar and its own way on.
  const lesson = path.startsWith("/learn/") && !!lessonContext(path.slice(7).replace(/\/$/, ""));
  // The countdown stands alone. It answers under every address, so the address can't tell.
  const waiting = useSelectedLayoutSegment() === "opening";
  if (waiting) return <main id="content">{children}</main>;
  return (
    <>
      <button type="button" className="skip" onClick={() => document.getElementById("content")?.focus()}>
        Skip the menu
      </button>
      {!lesson && (
        <header className="float">
          <Logo />
          <nav aria-label="Main">
            {MAIN.map(([href, label]) => (
              <Link key={href} href={href} aria-current={here(path, href)}>
                {label}
              </Link>
            ))}
          </nav>
          <ThemeSwitch />
          <Resume />
          <Menu />
        </header>
      )}
      <main id="content" tabIndex={-1}>
        {children}
      </main>
      {!lesson && <Foot />}
    </>
  );
}
