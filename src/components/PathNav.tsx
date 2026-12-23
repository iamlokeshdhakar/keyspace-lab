"use client";
import Link from "next/link";
import { LEVELS, lessonContext } from "@/data/curriculum";
import { useProgress } from "@/lib/progress";

export function PathNav({ current, label }: { current: string; label: string }) {
  const p = useProgress();
  const cur = lessonContext(current);
  return (
    <nav className="path" aria-label={label}>
      {LEVELS.flatMap((l) => l.modules).map((m) => (
        <details key={`${m.n}${m === cur?.module}`} open={m === cur?.module}>
          <summary>
            <span className="n">{m.n}</span>
            {m.title}
          </summary>
          <ul>
            {m.lessons.map((l) =>
              l.id ? (
                <li key={l.title}>
                  <Link href={`/learn/${l.id}`} aria-current={l.id === current ? "page" : undefined}>
                    <span className={`dot ${p.done[l.id] ? "done" : ""}`} aria-hidden>
                      {p.done[l.id] ? "✓" : ""}
                    </span>
                    <span>
                      {l.title}
                      {p.done[l.id] && <span className="sr"> (finished)</span>}
                    </span>
                  </Link>
                </li>
              ) : (
                <li key={l.title}>
                  <span className="off">
                    <span className="dot" aria-hidden style={{ borderStyle: "dashed" }} />
                    <span>{l.title}, planned</span>
                  </span>
                </li>
              ),
            )}
          </ul>
        </details>
      ))}
    </nav>
  );
}
