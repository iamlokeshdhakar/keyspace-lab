"use client";
import { challengeById } from "@/data/challenges";
import { Lab } from "@/labs/registry";
import type { Block } from "@/lib/types";
import { ChallengeCard } from "./Challenge";
import { Code } from "./Code";
import { Inline } from "./Markdown";
import { Star } from "./brand";

const NOTE: Record<string, string> = { version: "Which version?", simulation: "This is a simulation", simulator: "This is a simulation", estimate: "These are estimates", limit: "A limit to know", setting: "A setting to know", source: "From the source", trap: "A common trap", note: "Note", example: "Example", compare: "Think of it like this", skip: "You can skip this" };

export function BlockView({ b, under }: { b: Block; under?: string }) {
  switch (b.t) {
    case "p":
      return (
        <p>
          <Inline text={b.text} />
        </p>
      );
    case "ul":
    case "ol": {
      const T = b.t;
      return (
        <T {...(b.start && { start: b.start })}>
          {b.items.map((x, i) => (
            <li key={i}>
              <Inline text={x} />
            </li>
          ))}
        </T>
      );
    }
    case "code":
      return <Code text={b.text} lang={b.lang} />;
    case "table":
      return (
        <div className="scroll" tabIndex={0} role="group" aria-label="Table">
          <table>
            <thead>
              <tr>
                {b.head.map((h, i) =>
                  h ? (
                    <th key={i}>
                      <Inline text={h} />
                    </th>
                  ) : (
                    <td key={i} />
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j}>
                      <Inline text={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "reveal":
      return (
        <details className="reveal">
          <summary>{b.title}</summary>
          {b.blocks.map((x, i) => (
            <BlockView key={i} b={x} />
          ))}
        </details>
      );
    case "note":
      return (
        <div className="note">
          <Star />
          <div>
            <b>{NOTE[b.tone] ?? NOTE.note}</b>
            <p>
              <Inline text={b.text} />
            </p>
          </div>
        </div>
      );
    case "lab":
      return <Lab id={b.id} variant={b.opts} />;
    case "challenge":
      return <ChallengeCard id={b.id} titled={challengeById(b.id)?.title !== under} />;
    case "quiz":
      return null; // Its questions stand in steps of their own.
  }
}
