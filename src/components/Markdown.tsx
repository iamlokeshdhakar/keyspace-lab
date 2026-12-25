"use client";
import Link from "next/link";
import { Fragment, useId, useState, type ReactNode } from "react";
import { termById } from "@/data/glossary";

const RE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\([^)\s]+\))/g;

/** A word with a dotted line. Pressing it shows what it means, right there in the text. */
export function TermWord({ id, children, after }: { id: string; children: ReactNode; /** A full stop or comma behind the word. It stays on the same line. */ after?: string }) {
  const [open, setOpen] = useState(false);
  const box = useId();
  const t = termById(id);
  if (!t)
    return (
      <>
        {children}
        {after}
      </>
    );
  const word = (
    <button type="button" className="word" aria-expanded={open} aria-controls={box} onClick={() => setOpen(!open)}>
      {children}
    </button>
  );
  return (
    <>
      {after ? (
        <span className="hug">
          {word}
          {after}
        </span>
      ) : (
        word
      )}
      <span id={box} className="word-def" role="note" hidden={!open}>
        <strong>{t.term}:</strong> <Inline text={t.def} />
        {t.ex && (
          <>
            {" "}
            <span className="muted">
              Example: <Inline text={t.ex} />
            </span>
          </>
        )}
      </span>
    </>
  );
}

/** Code such as `--cluster fix` may break at the space, but not after a minus. Very long words still may. */
function whole(code: string): ReactNode {
  if (!code.includes("-")) return code;
  return code.split(/(\s+)/).map((w, i) => (w.includes("-") && w.length <= 26 ? <span key={i} className="hug">{w}</span> : w));
}

/** The four inline marks the lessons use: `code`, **bold**, *emphasis* and [links](url). */
export function Inline({ text }: { text: string }): ReactNode {
  const out: ReactNode[] = [];
  let at = 0;
  let taken = 0;
  for (const m of text.matchAll(RE)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    const s = m[0];
    taken = 0;
    if (s[0] === "`") out.push(<code>{whole(s.slice(1, -1))}</code>);
    else if (s.startsWith("**")) out.push(<strong><Inline text={s.slice(2, -2)} /></strong>);
    else if (s[0] === "*") out.push(<em>{s.slice(1, -1)}</em>);
    else {
      const [, label, url] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(s) ?? [];
      const after = url.startsWith("#term-") ? /^[.,;:?!)]+/.exec(text.slice(m.index + s.length))?.[0] : undefined;
      taken = after?.length ?? 0;
      out.push(
        url.startsWith("#term-") ? (
          <TermWord id={url.slice(6)} after={after}>
            <Inline text={label} />
          </TermWord>
        ) : url.startsWith("/") ? (
          <Link href={url}>{label}</Link>
        ) : (
          <a href={url} target="_blank" rel="noreferrer">
            {label}
          </a>
        ),
      );
    }
    at = m.index + s.length + taken;
  }
  if (at < text.length) out.push(text.slice(at));
  return out.map((x, i) => <Fragment key={i}>{x}</Fragment>);
}
