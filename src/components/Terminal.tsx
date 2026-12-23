"use client";
import { useEffect, useRef, useState } from "react";
import { COMMANDS } from "@/engine/commands";
import { formatReply } from "@/engine/reply";
import type { RedisHandle } from "@/lib/useRedis";

interface Line {
  text: string;
  kind: "in" | "out" | "err" | "dim";
}

/** A reply can have thousands of lines, and drawing them all makes the page slow. */
const MAX_LINES = 200;
export function shorten(text: string): string {
  const all = text.split("\n");
  const more = all.length - MAX_LINES;
  return more > 0 ? `${all.slice(0, MAX_LINES).join("\n")}\n(This page shows only the first ${MAX_LINES} lines. There ${more === 1 ? "is 1 more" : `are ${more.toLocaleString("en-US")} more`}.)` : text;
}

/** Colours a command line: command, quoted strings, numbers. */
export function CommandText({ line }: { line: string }) {
  const parts = line.match(/"(?:\\.|[^"])*"?|'[^']*'?|\s+|[^\s]+/g) ?? [];
  const first = parts.findIndex((p) => p.trim());
  return (
    <>
      {parts.map((p, i) => {
        if (/^\s+$/.test(p)) return p;
        const cls = i === first ? "tk-c" : /^["']/.test(p) ? "tk-s" : /^-?\d+(\.\d+)?$/.test(p) ? "tk-n" : "";
        return cls ? (
          <span key={i} className={cls}>
            {p}
          </span>
        ) : (
          p
        );
      })}
    </>
  );
}

export function Terminal({ handle, intro, short = false, onRun }: { handle: RedisHandle; intro?: string; short?: boolean; onRun?: (line: string) => void }) {
  const [lines, setLines] = useState<Line[]>(intro ? [{ text: intro, kind: "dim" }] : []);
  const [input, setInput] = useState("");
  const [pos, setPos] = useState<number | null>(null);
  // What was typed before the first press of the up arrow. The down arrow brings it back.
  const [draft, setDraft] = useState("");
  const out = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (out.current) out.current.scrollTop = out.current.scrollHeight;
  }, [lines]);

  const submit = (raw: string) => {
    const line = raw.trim();
    setInput("");
    setPos(null);
    if (!line) return;
    if (/^clear$/i.test(line)) {
      setLines([]);
      return;
    }
    const res = handle.run(line);
    setLines((l) => [...l, { text: line, kind: "in" as const }, { text: shorten(formatReply(res.reply)), kind: res.reply.t === "error" ? ("err" as const) : ("out" as const) }].slice(-400));
    onRun?.(line);
  };
  const recall = (d: number) => {
    const h = handle.history;
    if (!h.length) return;
    if (pos === null && d > 0) return;
    if (pos === null) setDraft(input);
    const next = Math.min(h.length, Math.max(0, (pos ?? h.length) + d));
    setPos(next === h.length ? null : next);
    setInput(h[next] ?? (pos === null ? input : draft));
  };
  const word = input.trimStart().split(/\s/)[0]?.toLowerCase() ?? "";
  const spec = COMMANDS[word];
  const maybe = !spec && word ? Object.values(COMMANDS).filter((c) => c.name.startsWith(word)).slice(0, 6) : [];
  // Tab completes the first word, and only while it is the only one. Otherwise it leaves the box as usual.
  const complete = maybe.length === 1 && !/\s/.test(input.trimStart());
  const prompt = handle.redis.queue ? "lab(TX)>" : "lab>";
  return (
    <div className={`term ${short ? "short" : ""}`}>
      <div className="term-out" ref={out} role="log" aria-label="Terminal output" tabIndex={0}>
        {lines.map((l, i) =>
          l.kind === "in" ? (
            <div key={i}>
              <span className="dim">lab&gt; </span>
              <CommandText line={l.text} />
            </div>
          ) : (
            <div key={i} className={l.kind}>
              {l.text}
            </div>
          ),
        )}
      </div>
      <form
        className="term-in"
        onSubmit={(e) => {
          e.preventDefault();
          submit(input);
        }}
      >
        <span aria-hidden style={{ color: "var(--term-dim)" }}>
          {prompt}
        </span>
        <input
          aria-label="Redis command"
          value={input}
          onChange={(e) => (setInput(e.target.value), setPos(null))}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp") recall(-1);
            else if (e.key === "ArrowDown") recall(1);
            else if (e.key === "l" && e.ctrlKey) setLines([]);
            else if (e.key === "Tab" && !e.shiftKey && complete) setInput(`${maybe[0].name.toUpperCase()} `);
            else return;
            e.preventDefault();
          }}
          placeholder="For example: SET name Ana"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
      </form>
      <div className="term-hint">
        {spec
          ? `${spec.summary}. How to type it: ${spec.usage}${spec.usage.includes("[") ? " (you can leave out what is in [ ])" : ""}`
          : complete
            ? `Press Tab for ${maybe[0].name.toUpperCase()}.`
            : maybe.length
              ? `Commands that start like this: ${maybe.map((c) => c.name.toUpperCase()).join(", ")}`
              : "Press Enter to run a command. The up arrow brings back earlier ones. CLEAR empties the screen."}
      </div>
    </div>
  );
}
