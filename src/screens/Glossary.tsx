"use client";
import Link from "next/link";
import { useState } from "react";
import { LabelRow, PageHead, two } from "@/components/brand";
import { Inline } from "@/components/Markdown";
import { lessonContext } from "@/data/curriculum";
import { GLOSSARY } from "@/data/glossary";
import { matches } from "@/lib/search";

export function GlossaryScreen() {
  const [q, setQ] = useState("");
  const found = GLOSSARY.filter((t) => matches(q, t.term, t.also.join(" "), t.def));
  const groups = [...new Set(found.map((t) => t.group))];
  return (
    <div className="wrap page">
      <PageHead label="Word list" right={`${GLOSSARY.length} words`} title="Technical words, in plain English">
        The special words of the lessons, each with a short meaning. Most also have an example. In a lesson you can also press a word with a dotted line under it to see its meaning.
      </PageHead>
      <label className="field" style={{ maxWidth: 420 }}>
        Search for a word
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="cache, thread, replica" />
      </label>
      <div aria-live="polite" className="sr">
        {q ? `${found.length} words` : ""}
      </div>
      {!found.length && <p style={{ marginTop: 20 }}>No word matches. Try a shorter one, or look on the page Look up a command.</p>}
      {groups.map((g, i) => (
        <section key={g} className="section">
          <LabelRow left={`${two(i + 1)} / ${g}`} />
          <h2 className="sr">{g}</h2>
          <dl className="words full">
            {found
              .filter((t) => t.group === g)
              .map((t) => (
                <div key={t.id} id={t.id}>
                  <dt>
                    {t.term}
                    {t.also.length > 0 && <span className="muted">also: {t.also.join(", ")}</span>}
                  </dt>
                  <dd>
                    <Inline text={t.def} />
                    {t.ex && (
                      <span className="muted">
                        Example: <Inline text={t.ex} />
                      </span>
                    )}
                    {t.lessons.slice(0, 2).map((id) => {
                      const l = lessonContext(id);
                      return (
                        l && (
                          <Link key={id} href={`/learn/${id}`}>
                            Lesson: {l.title}
                          </Link>
                        )
                      );
                    })}
                  </dd>
                </div>
              ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
