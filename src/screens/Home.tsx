"use client";
import { resumeAt, started } from "@/lib/resume";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ArrowLink, Go, LabelRow, Title, two } from "@/components/brand";
import { LabTile } from "@/components/Tiles";
import { ValueView } from "@/components/views";
import { CHALLENGES } from "@/data/challenges";
import { isReady, LEVELS, READY_LESSONS } from "@/data/curriculum";
import { LABS } from "@/data/labs";
import { PROJECTS } from "@/data/projects";
import { formatReply } from "@/engine/reply";
import { fmtBytes } from "@/engine/sizes";
import { splitArgs } from "@/engine/util";
import { useProgress } from "@/lib/progress";
import { useRedis } from "@/lib/useRedis";

/** What each example command does, in plain words. */
const TRY = [
  { line: "SET user:1 John", does: "Save the text John under the name user:1." },
  { line: "GET user:1", does: "Read the text back." },
  { line: 'APPEND user:1 " Appleseed"', does: "Add more text at the end. The reply is the new length." },
  { line: "INCR visits", does: "Count one visit. A counter that doesn't exist yet starts at 0." },
  { line: "HSET cart apples 3 pears 1", does: "Save a shopping cart: 3 apples and 1 pear, under one name." },
  { line: "ZADD scores 120 ana 90 bo", does: "Save two players with their scores. Redis keeps them in order." },
];
const FEATURED = ["terminal", "visits", "string", "eviction", "rdb", "cluster"];
const KIND: Record<string, string> = { string: "a text or a number", list: "a list", hash: "a group of named fields", set: "a set", zset: "a list of members in order of score", stream: "a stream" };

function TryIt() {
  const h = useRedis([]);
  const [line, setLine] = useState(TRY[0].line);
  const [key, setKey] = useState("user:1");
  const [wrong, setWrong] = useState("");
  const run = (l: string) => {
    const problem = !l.trim() ? "Type a command first, or press one of the examples." : !splitArgs(l) ? "A quote is missing. If you start with a quote, you also have to end with one." : "";
    setWrong(problem);
    if (problem) return;
    const r = h.run(l);
    if (r.argv[1]) setKey(r.argv[1]);
  };
  const kv = h.redis.lookup(key, "peek");
  const does = TRY.find((t) => t.line === line)?.does;
  return (
    <div className="try-card">
      <form
        className="hero-line"
        onSubmit={(e) => {
          e.preventDefault();
          run(line);
        }}
      >
        <span className="prompt" aria-hidden>
          &gt;
        </span>
        <input aria-label="Redis command" value={line} onChange={(e) => setLine(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
        <button type="submit" className="btn primary">
          Run it
        </button>
      </form>
      <p style={{ margin: 0 }}>
        <strong>What it means:</strong> {does ?? "This is your own command. Press Run it to see what Redis answers."}
      </p>
      <div>
        <p className="small muted" style={{ margin: "0 0 10px" }}>
          Or press one of these examples, from left to right:
        </p>
        <div className="presets">
          {TRY.map((t) => (
            <button key={t.line} type="button" onClick={() => (setLine(t.line), run(t.line))}>
              {t.line}
            </button>
          ))}
        </div>
      </div>
      <div aria-live="polite">
        {wrong && <p style={{ margin: 0 }}>{wrong}</p>}
        {!wrong && !h.last && <p style={{ margin: 0 }}>Press Run it. The answer appears here.</p>}
        {!wrong && h.last && (
          <p style={{ margin: 0 }}>
            <strong>Redis answers:</strong>{" "}
            <span className="mono small" style={{ whiteSpace: "pre-wrap" }}>
              {formatReply(h.last.reply)}
            </span>
            {kv && (
              <>
                <br />
                The name <span className="mono small">{key}</span> now holds {KIND[kv.value.type] ?? "a value"}. It needs {fmtBytes(h.redis.keyMemory(kv))} of memory.
              </>
            )}
          </p>
        )}
      </div>
      {kv && (
        <details className="reveal" style={{ margin: 0, maxWidth: "none" }}>
          <summary>See how Redis keeps it in memory</summary>
          <p>
            Redis calls this form <strong>{kv.value.enc}</strong>. You don&apos;t have to understand the picture yet: the lessons explain it step by step.
          </p>
          <ValueView kv={kv} />
        </details>
      )}
    </div>
  );
}

/** The map comes from the server, so that the browser doesn't load all texts of the architecture for a picture. */
export function HomeScreen({ map, components }: { map: ReactNode; components: number }) {
  const p = useProgress();
  const resume = started(p) ? resumeAt(p) : null;
  const first = READY_LESSONS[0];
  const start = resume ? <Go href={`/learn/${resume.id}`}>Continue: {resume.title}</Go> : <Go href={`/learn/${first.id}`}>Start lesson 1</Go>;
  return (
    <>
      <section className="hero">
        <LabelRow left="Free Redis course" right="No sign-up" />
        <p className="wordmark">
          keyspace<span className="stop drop">.</span>
        </p>
        <div className="hero-foot">
          <div>
            <h1 className="statement">
              <Title text="Learn Redis by trying it" light="Free, in your browser" />
            </h1>
            <p className="hero-lead">
              Redis is a very fast database that keeps its data in memory. Many websites and apps use it. This course explains how it works, from your first command to many servers, with short lessons and experiments you can press and change. You only need to know a little programming. You don&apos;t have to install anything.
            </p>
          </div>
          <div className="row" style={{ gap: 16 }}>
            {start}
            <button type="button" className="btn" onClick={() => document.getElementById("try")?.scrollIntoView({ block: "start" })}>
              Try a command first
            </button>
          </div>
        </div>
      </section>

      <section id="try" className="inset" aria-label="Try a command">
        <LabelRow left="01 / Try it" right="Safe to play with. Runs only in your browser" />
        <h2 className="statement">
          <Title text="Type a command" light="See what Redis answers" />
        </h2>
        <TryIt />
      </section>

      <section className="band">
        <LabelRow left="02 / What is Redis?" right="In one minute" />
        <div className="intro">
          <h2 className="pair">
            <Title text="A shared notebook" light="For programs" />
          </h2>
          <p>
            Programs write something down in Redis under a name, and any other program can read it by that name a moment later. Redis keeps everything in the computer&apos;s memory, which is much faster than a disk. All the names and their data together are called the <strong>keyspace</strong>, and that is where this site got its name.
          </p>
        </div>
        <div className="facts three after">
          {[
            ["A shop", "Remembers what is in your cart while you look around."],
            ["A game", "Keeps the list of high scores in order, all the time."],
            ["A news site", "Keeps the front page ready, so that the main database has less work."],
          ].map(([a, c]) => (
            <div key={a}>
              <span className="meta-label">For example</span>
              <h3>{a}</h3>
              <p>{c}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="band stone">
        <LabelRow left="03 / What you find here" right="All free" />
        <div className="intro">
          <h2 className="pair">
            <Title text="Read a little" light="Then try it" />
          </h2>
          <p>Each lesson starts with a problem, explains the idea in simple words and gives you something to try. At the end you check what you learned. Links lead to the official Redis docs.</p>
        </div>
        <div className="facts after">
          {[
            ["Lessons", READY_LESSONS.length, "Short pages, from the basics to the inside of Redis", "/learn"],
            ["Labs", LABS.length, "Experiments: press a button and see what Redis would do", "/labs"],
            ["Challenges", CHALLENGES.length, "Small exercises that the page checks for you", "/challenges"],
            ["Projects", PROJECTS.length, "Build something real, such as a leaderboard or a job queue, one decision at a time", "/system-design"],
          ].map(([a, b, c, href]) => (
            <div key={a}>
              <span className="meta-label">{a}</span>
              <b>{b}</b>
              <p>{c}</p>
              <ArrowLink href={String(href)}>Open</ArrowLink>
            </div>
          ))}
        </div>
      </section>

      <section className="band">
        <LabelRow left="04 / Where to start" right="Lessons in order" />
        <div className="intro">
          <h2 className="pair">
            <Title text="New to Redis?" light="Begin at the top" />
          </h2>
          <p>
            The first three modules need no Redis knowledge. A module is a small group of lessons on one topic. If you already use Redis at work, you can start with <Link href="/learn/strings-basics">module 4</Link>, which shows how Redis stores your data.
          </p>
        </div>
        <div className="after">
          <ol className="path-rows">
            {LEVELS.filter((l) => l.modules.some(isReady)).map((l) => {
              const ms = l.modules.filter(isReady);
              return (
                <li key={l.n}>
                  <Link href={`/modules/${ms[0]!.slug}`}>
                    <span className="ghost" aria-hidden>
                      {two(l.n)}
                    </span>
                    <span className="path-name">{l.title}</span>
                    <span className="muted">{ms.map((m) => m.title).join(", ")}</span>
                    <span className="meta-label">{l.audience}</span>
                    <span className="arrow" aria-hidden>
                      ↗
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
          <p style={{ margin: "20px 0 0" }}>
            <ArrowLink href="/learn">See the whole path</ArrowLink>
          </p>
        </div>
      </section>

      <section className="band dark">
        <LabelRow left="05 / Labs" right="Nothing real can break" />
        <div className="intro">
          <h2 className="pair">
            <Title text="Crash a server" light="See what is left" accent />
          </h2>
          <p>A lab is a small model of Redis with buttons. You can fill its memory, cut its power or add more servers, and see what happens to the data.</p>
        </div>
        <div className="lab-tiles after">
          {FEATURED.flatMap((id) => LABS.find((x) => x.id === id) ?? []).map((l) => (
            <LabTile key={l.id} lab={l} />
          ))}
        </div>
        <p style={{ margin: "26px 0 0" }}>
          <ArrowLink href="/labs">See all {LABS.length} labs</ArrowLink>
        </p>
      </section>

      <section className="band">
        <LabelRow left="06 / Architecture" right={`${components} components`} />
        <div className="look-in">
          <div>
            <h2 className="pair">
              <Title text="Look inside Redis" light="Press any part" />
            </h2>
            <p>An interactive map, from the first byte of a command to the files on the disk. Follow a write, a full memory or a server that fails, step by step. Each statement says where it comes from.</p>
            <Go href="/architecture">Open the map</Go>
          </div>
          {map}
        </div>
      </section>

      <section className="band stone">
        <LabelRow left="07 / Projects" right="You make the decisions" />
        <div className="poster">
          <div>
            <h2 className="pair" style={{ fontSize: "clamp(40px, 5.6vw, 84px)" }}>
              <Title text="Build a rate limiter" light="Test your choices" accent />
            </h2>
            <p style={{ margin: "26px 0", maxWidth: "46ch" }}>A rate limiter stops somebody from sending too many requests, for example more than 10 login attempts a minute. You choose how to count, send test traffic and see who gets through.</p>
            <div className="row" style={{ gap: 16 }}>
              <Go href="/system-design/rate-limiter">Open the project</Go>
              <Link className="btn" href="/system-design">
                See all {PROJECTS.length} projects
              </Link>
            </div>
          </div>
          <div className="tilt" aria-hidden>
            <span className="meta-label">Limit: 10 a minute</span>
            <p style={{ font: "700 40px/1.05 var(--font-display)", letterSpacing: "-0.05em", margin: "14px 0 8px" }}>20 got in</p>
            <p style={{ margin: 0, color: "#5e5d58" }}>Ten came at the end of one minute and ten at the start of the next. The simple way to count missed it.</p>
          </div>
        </div>
      </section>

      <section className="band dark">
        <LabelRow left="08 / Start" right="No sign-up. Your progress stays in this browser" />
        <div className="closing">
          <h2 className="pair">
            Ready?{" "}
            <br />
            <span className="light">{resume ? "Carry on" : "Start with lesson 1"}</span>
          </h2>
          <Link className="circle huge" href={`/learn/${(resume ?? first).id}`} aria-label={resume ? `Continue: ${resume.title}` : "Start with lesson 1"}>
            <span aria-hidden>→</span>
          </Link>
        </div>
        <div className="row" style={{ gap: 26, margin: "clamp(40px, 7vw, 96px) 0 34px" }}>
          <ArrowLink href="/playground">Try any command</ArrowLink>
          <ArrowLink href="/reference">Look up a command</ArrowLink>
          <ArrowLink href="/glossary">Look up a word</ArrowLink>
          <ArrowLink href="/about">About this site</ArrowLink>
        </div>
      </section>
    </>
  );
}
