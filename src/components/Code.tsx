"use client";
import { useState, type ReactNode } from "react";
import { CommandText } from "./Terminal";

const WORDS: Record<string, RegExp> = {
  c: /\b(if|else|while|for|return|struct|int|long|char|void|unsigned|static|const|sizeof|uint\d+_t|int\d+_t|size_t|break|continue|double|typedef)\b/g,
  lua: /\b(if|then|else|end|local|return|for|do|while|function|and|or|not|in|nil|true|false)\b/g,
  js: /\b(const|let|await|async|if|else|return|for|of|function|new|import|from|export|null|true|false)\b/g,
};
function line(l: string, lang: string): ReactNode {
  if (lang === "redis") return /^\s*#/.test(l) ? <span className="tk-m">{l}</span> : <CommandText line={l} />;
  const words = WORDS[lang === "ts" ? "js" : lang];
  if (!words) return l;
  const mark = lang === "lua" ? "--" : "//";
  const cut = l.indexOf(mark);
  const code = cut >= 0 ? l.slice(0, cut) : l;
  const parts: ReactNode[] = [];
  let at = 0;
  const re = new RegExp(`("(?:\\\\.|[^"])*"|'(?:\\\\.|[^'])*')|${words.source}|(\\b\\d+\\b)`, "g");
  for (const m of code.matchAll(re)) {
    parts.push(code.slice(at, m.index));
    parts.push(
      <span key={m.index} className={/^["']/.test(m[0]) ? "tk-s" : /^\d/.test(m[0]) ? "tk-n" : "tk-k"}>
        {m[0]}
      </span>,
    );
    at = m.index + m[0].length;
  }
  parts.push(code.slice(at));
  if (cut >= 0) parts.push(<span key="c" className="tk-m">{l.slice(cut)}</span>);
  return parts;
}

export function Code({ text, lang = "" }: { text: string; lang?: string }) {
  const [said, setSaid] = useState("Copy");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setSaid("Copied");
    } catch {
      setSaid("Select it by hand");
    }
    setTimeout(() => setSaid("Copy"), 1800);
  };
  return (
    <div className="codebox">
      <button type="button" className="copy" onClick={copy}>
        {said}
      </button>
      <pre tabIndex={0}>
        <code>
          {text.split("\n").map((l, i) => (
            <span key={i}>
              {line(l, lang)}
              {"\n"}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}
