"use client";
import { CommandText } from "@/components/Terminal";
import { formatReply } from "@/engine/reply";
import type { ExecResult } from "@/engine/redis";

/** The command a control stood for, and the reply it got. */
export function Ran({ last, line }: { last: ExecResult | null; line?: string }) {
  if (!last) return null;
  const text = formatReply(last.reply);
  return (
    <div className="wire" aria-live="polite">
      <div>
        <span className="muted">&gt; </span>
        <CommandText line={line ?? last.argv.join(" ")} />
      </div>
      <div style={{ whiteSpace: "pre-wrap", color: last.reply.t === "error" ? "var(--fail)" : undefined }}>{text.length > 600 ? `${text.slice(0, 600)}…` : text}</div>
    </div>
  );
}
