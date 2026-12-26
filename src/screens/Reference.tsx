"use client";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { ArrowLink, LabelRow, PageHead, two } from "@/components/brand";
import { Seg, Tabs } from "@/components/ui";
import { lessonContext } from "@/data/curriculum";
import { labById } from "@/data/labs";
import raw from "@/data/reference/commands.json";
import { ERRORS } from "@/data/reference/errors";
import { SETTINGS } from "@/data/reference/settings";
import { TOPICS } from "@/data/reference/topics";
import used from "@/data/reference/uses.generated.json";
import { COMMANDS } from "@/engine/commands";
import { BASELINE } from "@/engine/redis";
import { matches } from "@/lib/search";
import { plural } from "@/lib/words";

interface Command {
  n: string;
  g: string;
  /** What it does, in this project's words. */
  s: string;
  /** Arguments. */
  a: string;
  /** Version it arrived in. */
  v: string;
  c: string;
  /** Set for commands that come from a bundled module. */
  m?: string;
  /** Deprecated, and what to use instead. */
  d?: string | true;
  p: string;
}
const CMDS = raw as Command[];
const USES = used as Record<string, string[]>;
const GROUPS = [...new Set(CMDS.map((c) => c.g))];
const DOCS = "https://redis.io/docs/latest/";
type Part = "commands" | "topics" | "settings" | "errors";

function Lessons({ ids, lab }: { ids: string[]; lab?: string }) {
  const ready = ids.flatMap((id) => lessonContext(id) ?? []);
  const l = lab ? labById(lab) : undefined;
  return (
    <>
      {ready.map((x) => (
        <Link key={x.id} href={`/learn/${x.id}`}>
          {x.title}
        </Link>
      ))}
      {l && <Link href={`/labs/${l.id}`}>Lab: {l.title}</Link>}
    </>
  );
}
/** Commands of modules other than vector sets carry the version of their module. */
const arrived = (c: Command) => (c.m && c.m !== "vectorset" && Number(c.v.split(".")[0]) < 8 ? "In Redis since 8.0, before that a separate module" : `In Redis since version ${c.v}`);

function CommandRow({ c }: { c: Command }) {
  const sim = COMMANDS[c.n.toLowerCase()];
  return (
    <details className="ref-row">
      <summary>
        <strong className="mono">{c.n}</strong>
        <span>{c.s}</span>
        <span className="muted small">{c.d ? "old, avoid it" : c.v.startsWith("8.") ? `new in ${c.v.slice(0, -2)}` : ""}</span>
      </summary>
      <div className="in">
        <code className="wire" style={{ display: "block" }}>
          {c.n} {c.a}
        </code>
        <p className="muted" style={{ margin: 0 }}>
          {arrived(c)}
          {c.c && `. How the work grows: ${c.c}`}
          {typeof c.d === "string" && `. Use ${c.d} instead`}.{sim && " You can try it in the playground."}
        </p>
        <p className="row" style={{ margin: 0, gap: "6px 22px" }}>
          <ArrowLink href={`${DOCS}commands/${c.p}/`}>Official docs</ArrowLink>
          <Lessons ids={USES[c.n] ?? []} />
        </p>
      </div>
    </details>
  );
}

const NAMES: [Part, string][] = [["commands", "Commands"], ["topics", "Topics"], ["settings", "Settings"], ["errors", "Errors"]];
export function ReferenceScreen() {
  const [part, setPart] = useState<Part>("commands");
  const [group, setGroup] = useState("Strings");
  const [text, setText] = useState("");
  const q = useDeferredValue(text.trim().toLowerCase());
  const has = (...xs: (string | undefined)[]) => matches(q, ...xs);
  const cmds = q
    ? CMDS.filter((c) => has(c.n, c.s, c.g, c.a)).sort((a, b) => Number(b.n.toLowerCase().startsWith(q)) - Number(a.n.toLowerCase().startsWith(q)))
    : CMDS.filter((c) => c.g === group);
  const topics = TOPICS.map((g) => ({ ...g, items: g.items.filter((t) => !q || has(t.t, t.what)) })).filter((g) => g.items.length);
  const settings = SETTINGS.map((g) => ({ ...g, items: g.items.filter((s) => !q || has(s.n, s.what, g.title)) })).filter((g) => g.items.length);
  const errors = ERRORS.filter((e) => !q || has(e.code, e.when, e.fix));
  const counts: Record<Part, number> = { commands: cmds.length, topics: topics.flatMap((g) => g.items).length, settings: settings.flatMap((g) => g.items).length, errors: errors.length };
  const others = NAMES.filter(([p]) => p !== part && counts[p] > 0);
  /** Nothing here, but maybe under another tab: one press leads there. */
  const elsewhere = (
    <div className="row" style={{ marginTop: 18 }}>
      <span className="muted">{part === "commands" ? "No command matches." : "Nothing matches here."} {others.length ? "There are results in:" : "Try a shorter word."}</span>
      {others.map(([p, s]) => (
        <button key={p} type="button" className="btn" onClick={() => setPart(p)}>
          {s} ({counts[p]})
        </button>
      ))}
    </div>
  );
  return (
    <div className="wrap page">
      <PageHead label="Look up a command" right={`Redis ${BASELINE}`} title="Look up a Redis command" light="Or a topic, a setting, an error">
        Type a word in the search box, or choose a group. Press a command to see how to write it, and to find the lesson and the official page about it.
      </PageHead>
      <details className="reveal">
        <summary>How to read a command</summary>
        <ul>
          <li>
            Words in capital letters are typed as they are: <code>EX</code>. Words in small letters stand for your own values: <code>key</code>, <code>seconds</code>.
          </li>
          <li>
            Parts in <code>[ ]</code> are optional. A <code>|</code> means &quot;or&quot;: choose one. Three dots mean that you can repeat the part.
          </li>
          <li>
            Example: <code>SET key value [EX seconds | PX milliseconds]</code> means that you can write <code>SET code 1234</code> or <code>SET code 1234 EX 60</code>.
          </li>
          <li>
            &quot;How the work grows&quot; uses a short form. <code>O(1)</code> means the command takes the same work however much data you have. <code>O(N)</code> means that twice the data is twice the work, so be careful with very big keys.
          </li>
        </ul>
        <p>
          The commands to learn first are <code>SET</code>, <code>GET</code>, <code>DEL</code>, <code>EXISTS</code>, <code>EXPIRE</code>, <code>TTL</code> and <code>INCR</code>. <Link href="/learn/first-commands">This lesson</Link> explains them.
        </p>
      </details>
      <label className="field" style={{ maxWidth: 460, marginBottom: 22 }}>
        Search
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="expire, maxmemory, MOVED" autoComplete="off" spellCheck={false} />
      </label>
      <Tabs label="Part of the reference" value={part} options={NAMES.map(([p, s]) => [p, q ? `${s} (${counts[p]})` : s] as const)} onChange={setPart} />
      <div aria-live="polite" className="sr">
        {q ? `${counts[part]} results` : ""}
      </div>
      {part === "commands" && (
        <>
          {!q && (
            <div style={{ margin: "22px 0" }}>
              <Seg label="Group of commands" value={group} options={GROUPS.map((g) => [g, g] as const)} onChange={setGroup} />
            </div>
          )}
          <h2 className="sr">{q ? "Matching commands" : group}</h2>
          <LabelRow left={q ? "Results" : group} right={plural(cmds.length, "command")} />
          <div>
            {cmds.slice(0, 120).map((c) => (
              <CommandRow key={c.n} c={c} />
            ))}
          </div>
          {!cmds.length && elsewhere}
          {cmds.length > 120 && <p className="muted">Showing 120 of {cmds.length}. Type more to narrow it down.</p>}
        </>
      )}
      {part === "topics" &&
        topics.map((g, i) => (
          <section key={g.title} className="stage" style={{ paddingBottom: 34 }}>
            <LabelRow left={`${two(i + 1)} / ${g.title}`} />
            <h2 className="sr">{g.title}</h2>
            <ul className="refs">
              {g.items.map((t) => (
                <li key={t.t}>
                  <span>
                    <strong>{t.t}</strong>
                    <br />
                    <span className="muted">{t.what}</span>
                  </span>
                  <span className="row" style={{ gap: "4px 20px" }}>
                    <Lessons ids={[t.lesson]} lab={t.lab} />
                    <ArrowLink href={DOCS + t.doc}>Official docs</ArrowLink>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      {part === "settings" &&
        settings.map((g, i) => (
          <section key={g.title} className="stage" style={{ paddingBottom: 34 }}>
            <LabelRow left={`${two(i + 1)} / ${g.title}`} />
            <h2 className="sr">{g.title}</h2>
            <ul className="refs">
              {g.items.map((s) => (
                <li key={s.n}>
                  <span>
                    <strong className="mono small">{s.n}</strong>
                    <br />
                    <span className="muted">
                      Default <span className="mono small">{s.def}</span>
                      {s.fixed ? ", needs a restart" : ""}
                    </span>
                  </span>
                  <span>
                    {s.what}.{" "}
                    <span className="row" style={{ gap: "4px 20px", marginTop: 4 }}>
                      <Lessons ids={[s.lesson]} />
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <ArrowLink href={DOCS + g.doc}>Official docs on this part</ArrowLink>
          </section>
        ))}
      {part === "errors" && (
        <ul className="refs" style={{ marginTop: 22 }}>
          {errors.map((e) => (
            <li key={e.code}>
              <strong className="mono small">{e.code}</strong>
              <span>
                {e.when} <span className="muted">{e.fix}</span>
                <span className="row" style={{ gap: "4px 20px", marginTop: 4 }}>
                  <Lessons ids={[e.lesson]} />
                  <ArrowLink href={`${DOCS}develop/reference/errors/${e.page ? `common/${e.page}` : "all/redis"}/`}>Official docs</ArrowLink>
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {part !== "commands" && !counts[part] && elsewhere}
      <p className="small muted" style={{ marginTop: 40 }}>
        How to write each command, its version and its cost come from the official Redis docs of 21 December 2026. The descriptions are written for this site.
      </p>
    </div>
  );
}
