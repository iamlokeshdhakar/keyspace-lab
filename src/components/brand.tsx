import Link from "next/link";
import type { ReactNode } from "react";

/** A heading's text with its full stop. `accent` colours the stop; use that once or twice per screen. */
export function Title({ text, light, accent = false }: { text: string; light?: string; accent?: boolean }) {
  return (
    <>
      <Stopped text={text} accent={accent && !light} />
      {light && (
        <span className="light">
          <Stopped text={light} accent={accent} />
        </span>
      )}
    </>
  );
}
function Stopped({ text, accent }: { text: string; accent: boolean }) {
  const t = text.replace(/\.$/, "");
  if (/[?!…]$/.test(t)) return t;
  // The last word and the stop stay on one line.
  const cut = t.lastIndexOf(" ") + 1;
  return (
    <>
      {t.slice(0, cut)}
      <span style={{ whiteSpace: t.length - cut > 22 ? undefined : "nowrap" }}>
        {t.slice(cut)}
        <span className={accent ? "stop" : undefined}>.</span>
      </span>
    </>
  );
}

export function Star({ size = 20 }: { size?: number }) {
  return (
    <svg className="star" width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9L4.9 19.1" />
    </svg>
  );
}

export function LabelRow({ left, right }: { left: ReactNode; right?: ReactNode }) {
  return (
    <div className="label-row">
      <span className="label">{left}</span>
      {right && <span className="meta-label">{right}</span>}
    </div>
  );
}

export function PageHead({ label, right, title, light, children }: { label: string; right?: ReactNode; title: string; light?: string; children?: ReactNode }) {
  return (
    <header className="head-block">
      <LabelRow left={label} right={right} />
      <h1>
        <Title text={title} light={light} accent />
      </h1>
      {children && <p>{children}</p>}
    </header>
  );
}

/** The one primary action of a view: a pill with an arrow in a circle. */
export function Go({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link className="btn primary go" href={href}>
      {children}
      <i aria-hidden>↗</i>
    </Link>
  );
}
export function ArrowLink({ href, children }: { href: string; children: ReactNode }) {
  const inner = (
    <>
      {children}
      <i aria-hidden>↗</i>
    </>
  );
  return href.startsWith("/") ? (
    <Link className="arrow-link" href={href}>
      {inner}
    </Link>
  ) : (
    <a className="arrow-link" href={href} target="_blank" rel="noreferrer">
      {inner}
    </a>
  );
}
export const two = (n: number) => String(n).padStart(2, "0");
