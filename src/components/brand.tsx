import Link from "next/link";
import type { ReactNode } from "react";

/** A heading's text with its full stop. `accent` colours the stop; use that once or twice per screen. */
export function Title({ text, light, accent = false }: { text: string; light?: string; accent?: boolean }) {
  return (
    <>
      <Stopped text={text} accent={accent && !light} />
      {/* The space keeps the two sentences apart for search engines and screen readers. On the screen each has its own line. */}
      {light && " "}
      {light && (
        <span className="light">
          <Stopped text={light} accent={accent} />
        </span>
      )}
    </>
  );
}
/** The name of a program stays on one line: redis-cli. */
const whole = (t: string) =>
  t.split(/(redis-\w+)/).map((x, i) =>
    i % 2 ? (
      <span key={i} style={{ whiteSpace: "nowrap" }}>
        {x}
      </span>
    ) : (
      x
    ),
  );
function Stopped({ text, accent }: { text: string; accent: boolean }) {
  const t = text.replace(/\.$/, "");
  if (/[?!…]["”]?$/.test(t)) return whole(t);
  // The last word and the stop stay on one line.
  const cut = t.lastIndexOf(" ") + 1;
  return (
    <>
      {whole(t.slice(0, cut))}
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

/** The top of a page: a label, the name in two weights, and one paragraph beside it. */
export function PageHead({ label, right, title, light, children }: { label: string; right?: ReactNode; title: string; light?: string; children?: ReactNode }) {
  return (
    <header className="head-block">
      <LabelRow left={label} right={right} />
      <div className="intro">
        <h1 className="mega">
          <Title text={title} light={light} accent />
        </h1>
        {children && <p className="lead-in">{children}</p>}
      </div>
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
