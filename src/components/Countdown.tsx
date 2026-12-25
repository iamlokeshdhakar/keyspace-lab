"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { CLOCK, parts, secondsLeft } from "@/lib/opening";
import { ThemeSwitch } from "./Shell";

/** Asks the server for its time. Gives how far this device's clock is behind it, and whether the site is open. */
async function ask(): Promise<{ behind: number; open: boolean }> {
  const before = Date.now();
  const res = await fetch(CLOCK, { cache: "no-store", signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(String(res.status));
  const { now, opens } = (await res.json()) as { now: number; opens: number };
  return { behind: now - (before + Date.now()) / 2, open: now >= opens };
}

/** Three fireworks out of the signs of the site: lines, circles and squares. */
const BURSTS = [
  { x: 210, y: 170, r: 128, n: 16, hue: 0 },
  { x: 372, y: 330, r: 86, n: 12, hue: 1 },
  { x: 118, y: 398, r: 66, n: 10, hue: 2 },
];
const round = (v: number) => Math.round(v * 10) / 10;
function Fireworks() {
  return (
    <svg className="works" viewBox="0 0 480 500" aria-hidden="true" focusable="false" fill="none">
      {BURSTS.map((b) => (
        <g key={b.x} className={`burst h${b.hue}`} style={{ transformOrigin: `${b.x}px ${b.y}px` }}>
          <path className="trail" d={`M${b.x} 500V${b.y + 22}`} />
          {Array.from({ length: b.n }, (_, i) => {
            const a = (i / b.n) * Math.PI * 2;
            const far = b.r * (i % 2 ? 0.74 : 1);
            const [cx, cy] = [Math.cos(a), Math.sin(a)];
            const [ex, ey] = [round(b.x + cx * far), round(b.y + cy * far)];
            return (
              <g key={i}>
                <path d={`M${round(b.x + cx * 24)} ${round(b.y + cy * 24)}L${round(b.x + cx * (far - 12))} ${round(b.y + cy * (far - 12))}`} />
                {i % 2 ? <circle cx={ex} cy={ey} r="4.5" /> : <rect className="solid" x={ex - 5} y={ey - 5} width="10" height="10" />}
              </g>
            );
          })}
          <rect className="solid" x={b.x - 7} y={b.y - 7} width="14" height="14" />
        </g>
      ))}
    </svg>
  );
}

const never = () => () => {};
/** The same moment on the clock of the reader, when that clock shows another time. */
function useLocal(at: number, time: string): string {
  return useSyncExternalStore(
    never,
    () => {
      try {
        const f = (timeZone?: string) => new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...(timeZone && { timeZone }) }).format(at);
        return time.includes("India") && f() === f("Asia/Kolkata") ? "" : f();
      } catch {
        return "";
      }
    },
    () => "",
  );
}

export function Countdown({ at, day, time, inside }: { at: number; day: string; time: string; inside: string }) {
  const [left, setLeft] = useState<number>();
  const local = useLocal(at, time);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let behind = 0;
    let first = true;
    let gone = false;
    const later = (ms: number, f: () => void) => {
      clearTimeout(timer);
      if (!gone) timer = setTimeout(f, ms);
    };
    /** Each round reads the clock again and ends just after the next full second, so a sleeping tab is right at once. */
    const tick = () => {
      const now = Date.now() + behind;
      setLeft(secondsLeft(at, now));
      if (now < at) later(((at - now) % 1000 || 1000) + 5, tick);
      // Only the server opens the site. Everybody waits up to a second longer than the others, so that not all of them ask at once.
      else later(Math.random() * 1000, check);
    };
    const check = () =>
      ask().then(
        (s) => {
          if (gone) return;
          behind = s.behind;
          if (!s.open) tick();
          // The page is still the countdown although the site is open: an old copy. It tries again, but not in a hurry.
          else if (first) later(8000, () => location.reload());
          else location.reload();
          first = false;
        },
        () => {
          first = false;
          // No answer: the device's own clock has to do, and at the end it asks again every five seconds.
          if (Date.now() + behind < at) tick();
          else {
            setLeft(0);
            later(5000, check);
          }
        },
      );
    const back = () => {
      if (document.visibilityState === "visible") void check();
    };
    void check();
    document.addEventListener("visibilitychange", back);
    addEventListener("pageshow", back);
    return () => {
      gone = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
      removeEventListener("pageshow", back);
    };
  }, [at]);

  return (
    <div className="opening">
      <Fireworks />
      <div className="opening-in">
        <header>
          <p className="logo">
            keyspace<span className="stop">.</span>
          </p>
          <ThemeSwitch />
        </header>
        <div className="opening-say">
          <p className="label">
            {day}, {time}
          </p>
          <h1>
            A new year, a new course. <span className="light">Keyspace Lab opens <span className="needs-js">in</span><span className="without-js">soon</span></span>
          </h1>
          <div className="clock needs-js" role="timer">
            {(left === undefined ? parts(0) : parts(left)).map(([name, n]) => (
              <span key={name}>
                <b>{left === undefined ? "··" : String(n).padStart(2, "0")}</b> <small>{name}</small>
              </span>
            ))}
          </div>
          <div className="ttl-line needs-js">
            <p>
              <span aria-hidden>&gt; </span>TTL opening
            </p>
            <p aria-hidden>(integer) {left ?? "…"}</p>
          </div>
          <p className="opening-what">Learn Redis, a very fast database that keeps its data in memory. {inside}, free and without an account.</p>
          <p className="small">
            {left === 0 ? (
              <>
                It is time. If the page doesn&apos;t change by itself, <a href="?">load it again</a>.
              </>
            ) : (
              <>
                The site opens here by itself on {day} at {time}.{local && ` On your clock, that is ${local}.`} <span className="needs-js">TTL is a real Redis command. It says how many seconds a key has left.</span>
              </>
            )}
          </p>
          <noscript>
            <p className="small">This page counts down only with JavaScript. Without it, load the page again after the opening.</p>
          </noscript>
        </div>
        <p className="opening-foot">An independent project, not made by Redis Ltd. We count visits to this page with Vercel Web Analytics, without cookies.</p>
      </div>
    </div>
  );
}
