"use client";
import Link from "next/link";
import { useState } from "react";
import { LabelRow, PageHead, Title, two } from "@/components/brand";
import { ChallengeCard } from "@/components/Challenge";
import { Seg, Tabs } from "@/components/ui";
import { CHALLENGES } from "@/data/challenges";
import { isReady, lessonContext, MODULES, READY_LESSONS } from "@/data/curriculum";
import { labLook, moduleLook } from "@/data/look";
import { labById, LABS } from "@/data/labs";
import { PROJECTS } from "@/data/projects";
import { Lab } from "@/labs/registry";
import { TerminalLab } from "@/labs/basics";
import { LabTile, UpNext } from "@/components/Tiles";
import { useProgress } from "@/lib/progress";
import { matches } from "@/lib/search";
import type { AtlasGroup } from "@/lib/types";

/** Labs in groups that a visitor understands without knowing the modules. */
const LAB_GROUPS: [string, string, string, number, number][] = [
  ["The basics", "Meet the server", "Send it your first command", 1, 3],
  ["Types of data", "Open the boxes", "See how each type is stored", 4, 9],
  ["Memory", "Count the bytes", "Then run out of them", 10, 12],
  ["Saving to disk", "Pull the plug", "See what is left", 13, 15],
  ["Speed", "Make it wait", "Then find out why", 16, 19],
  ["Many servers", "Stop a server", "See who takes over", 20, 24],
  ["Programs and messages", "Do more in one step", "And tell the others", 25, 28],
  ["Real systems", "Keep it right", "When everybody wants it at once", 29, 32],
  ["The source code", "Open the machine", "And read it line by line", 33, 35],
];

export function LabsScreen() {
  return (
    <>
      <div className="page-top wrap">
        <PageHead label="The labs" right={`${LABS.length} working models`} title="Redis labs" light="Break things on purpose">
          A lab is a small model of Redis with buttons and sliders. You change something and see what happens. It runs in your browser, and each lab says what is real in it and what is simplified.
        </PageHead>
      </div>
      {LAB_GROUPS.map(([name, bold, light, from, to], g) => {
        const mine = LABS.filter((l) => l.module >= from && l.module <= to);
        const modules = MODULES.filter((m) => m.n >= from && m.n <= to && isReady(m));
        return (
          <section key={name} className={`band ${g % 2 ? "" : "dark"}`}>
            <LabelRow
              left={`${two(g + 1)} / ${name}`}
              right={
                <>
                  Modules{" "}
                  {modules.map((m, i) => (
                    <span key={m.n}>
                      {i > 0 && ", "}
                      <Link href={`/modules/${m.slug}`}>{m.n}</Link>
                    </span>
                  ))}
                </>
              }
            />
            <div className="intro">
              <h2 className="big">
                <Title text={bold} light={light} />
              </h2>
            </div>
            <div className="lab-tiles">
              {mine.map((l) => (
                <LabTile key={l.id} lab={l} />
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

/** What the kinds of labs mean. */
const MODE: Record<string, string> = {
  "Command simulator": "You type commands, and a small copy of Redis in your browser answers.",
  "Exact calculation": "The numbers come from the same formulas that Redis uses.",
  "Visual simulation": "It shows what happens, in the right order. The times are examples, not measurements.",
};
export function LabScreen({ id }: { id: string }) {
  const meta = labById(id);
  const vs = meta?.variants;
  const [v, setV] = useState(vs?.[0][0] ?? "");
  const m = MODULES.find((x) => x.n === meta?.module);
  if (!meta || !m) return null;
  const next = LABS[(LABS.indexOf(meta) + 1) % LABS.length]!;
  /** Its own module, and every module that has no other lab. */
  const homes = MODULES.filter((x) => x === m || (x.labIds.length > 0 && x.labIds.every((l) => l === id)));
  return (
    <>
      <section className={`band page-top lab-top hue hue-${moduleLook(m.n).hue}`}>
        <div className="lab-cover">
          <p className="crumb">
            <Link href="/labs">All labs</Link>, <Link href={`/modules/${m.slug}`}>module {m.n}</Link>
          </p>
          <h1>
            <Title text={meta.title} light={labLook(id).turn} accent />
          </h1>
          <div>
            <p>{meta.blurb}</p>
            <details className="real">
              <summary>{meta.mode}. What is real here?</summary>
              <p>{MODE[meta.mode]}</p>
              <p>{meta.limits}</p>
            </details>
          </div>
        </div>
      </section>
      <section className="band lab-bench" aria-label="The lab">
        {vs && <Tabs label="Version of this lab" value={v} options={vs} onChange={setV} />}
        <h2 className="sr">The lab</h2>
        <Lab key={v} id={id} variant={v} alone />
      </section>
      <section className="band stone">
        <LabelRow left="Lessons" right={homes.length > 1 ? `Modules ${homes[0]!.n} to ${homes.at(-1)!.n}` : `Module ${m.n}: ${m.title}`} />
        <div className="intro">
          <h2 className="big">
            <Title text="Want to know why?" light="These lessons explain it" />
          </h2>
        </div>
        <ol className="lab-lessons">
          {homes
            .flatMap((x) => x.lessons)
            .filter((l) => l.id)
            .map((l, i) => (
              <li key={l.id}>
                <span className="label">{two(i + 1)}</span>
                <Link className="arrow-link" href={`/learn/${l.id}`}>
                  {l.title} <i aria-hidden>↗</i>
                </Link>
              </li>
            ))}
        </ol>
      </section>
      <UpNext href={`/labs/${next.id}`} label="Next lab" title={next.title} light={labLook(next.id).turn} />
    </>
  );
}

export function PlaygroundScreen() {
  return (
    <div className="wrap page">
      <PageHead label="Playground" right="A simulated Redis" title="Try any Redis command" light="Nothing can break">
        This is a small copy of Redis that runs in your browser. It behaves like the real one for more than 100 commands. Nothing you type leaves this page.
      </PageHead>
      <ol style={{ maxWidth: "68ch" }}>
        <li>
          Type <code>SET name Ana</code> and press Enter. This saves the text Ana under the name <code>name</code>.
        </li>
        <li>
          Type <code>GET name</code>. Redis answers with the text.
        </li>
        <li>
          Type <code>HELP</code> to see all commands, or press &quot;Load sample data&quot; to get some keys to look at.
        </li>
      </ol>
      <h2 className="sr">Workspace</h2>
      <TerminalLab full />
      <p className="muted small">
        For later: <span className="mono">CONFIG SET maxmemory 2kb</span> gives this Redis very little memory, so you can see what happens when it is full. <Link href="/learn/eviction-policies">The lesson on full memory</Link> explains it.
      </p>
    </div>
  );
}

const KIND = { terminal: "Type commands", answer: "Calculate a number", choice: "Choose the right answers", order: "Put steps in order" } as const;
const PLACE = new Map(READY_LESSONS.map((l, i) => [l.id, i]));
/** In the order of the lessons. Two exercises of one lesson keep the order of the data. */
const IN_ORDER = [...CHALLENGES].sort((a, b) => PLACE.get(a.lesson)! - PLACE.get(b.lesson)!);
export function ChallengesScreen() {
  const p = useProgress();
  const [f, setF] = useState<"all" | "open">("all");
  const [open, setOpen] = useState<string | null>(null);
  const solved = CHALLENGES.filter((c) => p.challenges[c.id]).length;
  const [module, setModule] = useState(0);
  const list = IN_ORDER.filter((c) => (!module || lessonContext(c.lesson)?.module.n === module) && (f === "all" || !p.challenges[c.id] || c.id === open));
  return (
    <div className="wrap page">
      <PageHead label="Challenges" right={`${solved} of ${CHALLENGES.length} solved`} title="Redis exercises" light="Checked for you">
        Press a title to open the exercise. The page tells you if your answer is right, and you can try as often as you like. They are in the same order as the lessons. Read the lesson first if you are new to the topic.
      </PageHead>
      <div className="row end">
        <Seg label="Show" value={f} options={[["all", "All"], ["open", "Not solved yet"]]} onChange={setF} />
        <label className="field">
          Module
          <select value={module} onChange={(e) => setModule(Number(e.target.value))}>
            <option value={0}>All modules</option>
            {MODULES.map((m) => (
              <option key={m.n} value={m.n}>
                {m.n}. {m.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ul className="items">
        {list.map((c) => {
          const ctx = lessonContext(c.lesson);
          return (
            <li key={c.id}>
              <button type="button" className="item item-btn" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>
                <span className="no">{two(IN_ORDER.indexOf(c) + 1)}</span>
                <b>{c.title}</b>
                <span>
                  {KIND[c.type]}, module {ctx?.module.n}: {ctx?.module.title}
                </span>
                <span className={`tag ${p.challenges[c.id] ? "ok" : ""}`}>{p.challenges[c.id] ? "solved" : "not solved"}</span>
              </button>
              {open === c.id && (
                <div style={{ padding: "4px 0 26px" }}>
                  <ChallengeCard id={c.id} />
                  <p className="small" style={{ margin: "10px 0 0" }}>
                    This belongs to the lesson <Link href={`/learn/${c.lesson}`}>{ctx?.title}</Link>.
                  </p>
                </div>
              )}
            </li>
          );
        })}
        {list.length === 0 && <li style={{ padding: "18px 0" }}>{module ? "You've solved all exercises of this module." : "You've solved them all."}</li>}
      </ul>
    </div>
  );
}

export function ProjectsScreen() {
  return (
    <div className="wrap page">
      <PageHead label="Projects" right={`${PROJECTS.filter((x) => x.href).length} ready, ${PROJECTS.filter((x) => !x.href).length} planned`} title="Build real things with Redis" light="One decision at a time">
        In a project you design a part of a real system. You choose between designs, send test requests through a simulation and see what goes wrong. You don&apos;t write code. It helps if you know the basic commands from module 2.
      </PageHead>
      <ul className="items">
        {PROJECTS.map((x, i) => {
          const body = (
            <>
              <span className="no">{two(i + 1)}</span>
              <b>{x.title}</b>
              <span>{x.decision}</span>
              <span className={`tag ${x.href ? "ok" : ""}`}>{x.href ? "ready" : "not ready yet"}</span>
            </>
          );
          return (
            <li key={x.title}>
              {x.href ? (
                <Link className="item" href={x.href}>
                  {body}
                </Link>
              ) : (
                <div className="item">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function InternalsScreen({ atlas, baseline }: { atlas: AtlasGroup[]; baseline: string }) {
  const [q, setQ] = useState("");
  const hit = (s: string) => matches(q, s);
  const groups = atlas.map((g) => ({ ...g, items: g.items.filter((i) => hit(`${i.file} ${i.symbol} ${i.what} ${g.title}`)) })).filter((g) => g.items.length);
  return (
    <div className="wrap page">
      <PageHead label="Source code map" right={`Redis ${baseline}`} title="Where things are" light="In the Redis source code">
        This page is for people who want to read the code of Redis itself, which is written in the language C. You don&apos;t need it for the lessons. It lists the most important functions, says what each one does, and links to the exact line on GitHub.
      </PageHead>
      <label className="field" style={{ maxWidth: 420 }}>
        Search for a file, a function or a topic
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="evict, dictRehash, fork" />
      </label>
      <div aria-live="polite" className="sr">
        {q ? `${groups.reduce((n, g) => n + g.items.length, 0)} results` : ""}
      </div>
      {groups.length === 0 && <p style={{ marginTop: 20 }}>No function matches. Try a file name such as dict.c.</p>}
      {groups.map((g, n) => (
        <section key={g.title} className="section">
          <LabelRow left={`${two(n + 1)} / ${g.title}`} right={`${g.items.length} functions and types`} />
          <h2 className="sr">
            <Title text={g.title} />
          </h2>
          <p className="muted" style={{ maxWidth: "68ch" }}>
            {g.about}{" "}
            {g.lessons.map((l, i) => {
              const c = lessonContext(l);
              return c ? (
                <span key={l}>
                  {i === 0 ? "Explained in " : ", "}
                  <Link href={`/learn/${l}`}>{c.title}</Link>
                </span>
              ) : null;
            })}
          </p>
          <div className="scroll" tabIndex={0} role="group" aria-label={`Table: ${g.title}`}>
            <table>
              <thead>
                <tr>
                  <th>Function or type</th>
                  <th>File and line</th>
                  <th>What it does</th>
                </tr>
              </thead>
              <tbody>
                {g.items.map((i) => (
                  <tr key={i.file + i.symbol}>
                    <td>
                      <a className="mono small" href={i.url} target="_blank" rel="noreferrer">
                        {i.symbol}
                      </a>
                    </td>
                    <td className="mono small" style={{ whiteSpace: "nowrap" }}>
                      {i.file}:{i.line}
                    </td>
                    <td>{i.what}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
