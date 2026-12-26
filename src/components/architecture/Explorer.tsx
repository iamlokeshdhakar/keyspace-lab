"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FLOWS, PARTS, VIEWS, linkOf, linksOf, partOf, viewOf } from "@/data/architecture/index.ts";
import { LAYERS, type Layer } from "@/data/architecture/types.ts";
import { Glyph } from "./Glyph";
import { FlowPanel, Intro, PartPanel } from "./Panel";
import { neighbour, route, type Shape } from "./geometry.ts";

/** From the outside to the inside: where the parts of a view are. */
const LEVELS = [
  ["cluster", "Cluster"],
  ["server", "Server"],
  ["db", "Database"],
  ["kvobj", "Key"],
  ["encoding", "Value"],
] as const;
const MOST = 3,
  TIME = 7000;
const DIRS: Record<string, "l" | "r" | "t" | "b"> = { ArrowLeft: "l", ArrowRight: "r", ArrowUp: "t", ArrowDown: "b" };
const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
type Place = { k: number; x: number; y: number };
/** What the address asks for, such as ?part=dict or ?flow=get. */
function asked() {
  const q = new URLSearchParams(location.search),
    flow = FLOWS.find((f) => f.id === q.get("flow")),
    part = q.get("part"),
    view = VIEWS.find((v) => v.id === q.get("view") && (!part || v.boxes.some((b) => b.part === part))) ?? (part ? VIEWS.find((v) => v.boxes.some((b) => b.part === part)) : undefined);
  return { view: flow?.view ?? view?.id ?? "overview", key: !flow && part ? view?.boxes.find((b) => b.part === part)?.key : undefined, flow: flow?.id };
}

export default function Explorer() {
  const [first] = useState(asked);
  const [viewId, setView] = useState(first.view),
    [key, setKey] = useState<string | undefined>(first.key),
    [flowId, setFlow] = useState<string | undefined>(first.flow),
    [step, setStep] = useState(0),
    [playing, setPlaying] = useState(false),
    [large, setLarge] = useState(false);
  const [box, setBox] = useState({ w: 0, h: 0 }),
    [at, setAt] = useState<Place>({ k: 1, x: 0, y: 0 }),
    [still, setStill] = useState(true);
  const root = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLDivElement>(null),
    heading = useRef<HTMLHeadingElement>(null),
    panel = useRef<HTMLElement>(null),
    back = useRef<string | undefined>(undefined);
  const view = viewOf(viewId),
    flow = FLOWS.find((f) => f.id === flowId),
    now = flow?.steps[step];
  const shape: Shape = box.w && box.w < 620 ? "tall" : "wide",
    [sw, sh] = view.size[shape];
  const fit = box.w ? Math.min(large ? Infinity : 1.3, box.w / sw, large && box.h ? box.h / sh : Infinity) : 1;
  const lines = useMemo(() => route(view, shape), [view, shape]);
  const chosen = key ? view.boxes.find((b) => b.key === key) : undefined,
    part = chosen && partOf(chosen.part);

  /* The size of the picture, and the whole picture as the first look at it. */
  useLayoutEffect(() => {
    const el = canvas.current!;
    const read = () => setBox((o) => (o.w === el.clientWidth && o.h === el.clientHeight ? o : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, [large]);
  const keep = useCallback(
    (p: Place): Place => {
      const k = Math.min(Math.max(p.k, fit), Math.max(MOST, fit)),
        hold = (v: number, room: number, size: number) => (size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, v)));
      return { k, x: hold(p.x, box.w || sw, sw * k), y: hold(p.y, box.h || sh, sh * k) };
    },
    [fit, box, sw, sh],
  );
  const frame = `${viewId} ${shape} ${box.w} ${box.h} ${fit}`;
  const [framed, setFramed] = useState("");
  if (framed !== frame) {
    setFramed(frame);
    setStill(true);
    setAt(keep({ k: fit, x: 0, y: 0 }));
  }
  /** Zooms around a point of the canvas, or around its middle. */
  const zoom = useCallback(
    (by: number, px = box.w / 2, py = box.h / 2) => {
      setAt((o) => {
        const k = Math.min(Math.max(o.k * by, fit), Math.max(MOST, fit)),
          r = k / o.k;
        return keep({ k, x: px - (px - o.x) * r, y: py - (py - o.y) * r });
      });
    },
    [box, fit, keep],
  );
  /** Brings a box into the visible part of the canvas. */
  const reveal = useCallback(
    (id: string) => {
      const r = view.boxes.find((b) => b.key === id)?.[shape];
      if (!r) return;
      setStill(false);
      setAt((o) => {
        const l = r[0] * o.k + o.x,
          t = r[1] * o.k + o.y,
          w = r[2] * o.k,
          h = r[3] * o.k;
        return l >= 0 && t >= 0 && l + w <= box.w && t + h <= box.h ? o : keep({ k: o.k, x: box.w / 2 - (r[0] + r[2] / 2) * o.k, y: box.h / 2 - (r[1] + r[3] / 2) * o.k });
      });
    },
    [view, shape, box, keep],
  );
  const boxEl = (id: string) => canvas.current?.querySelector<HTMLElement>(`[data-key="${id}"]`);

  /* Choosing. */
  const pick = useCallback(
    (id: string) => {
      back.current = id;
      setFlow(undefined);
      setPlaying(false);
      setKey(id);
      reveal(id);
      requestAnimationFrame(() => {
        heading.current?.focus({ preventScroll: true });
        panel.current?.scrollTo?.(0, 0);
        const r = boxEl(id)?.getBoundingClientRect();
        if (r && !large && innerWidth < 900 && r.bottom > innerHeight * 0.42) scrollBy({ top: r.top - innerHeight * 0.18, behavior: calm() ? "auto" : "smooth" });
      });
    },
    [reveal, large],
  );
  const close = useCallback(() => {
    setKey(undefined);
    setFlow(undefined);
    setPlaying(false);
    const id = back.current;
    requestAnimationFrame(() => (id ? boxEl(id) : root.current?.querySelector<HTMLElement>('.arch-views button[aria-pressed="true"]'))?.focus({ preventScroll: true }));
  }, []);
  /** Another view. A chosen component stays chosen if the new view has it too. */
  const show = useCallback(
    (id: string, want = chosen?.part) => {
      const k = want && viewOf(id).boxes.find((b) => b.part === want)?.key;
      setView(id);
      setFlow(undefined);
      setPlaying(false);
      setKey(k || undefined);
      back.current = k || undefined;
    },
    [chosen],
  );
  const open = (id: string) => {
    const here = view.boxes.find((b) => b.part === id);
    if (here) return pick(here.key);
    const v = VIEWS.find((x) => x.boxes.some((b) => b.part === id))!;
    show(v.id, id);
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  };
  const follow = (id: string) => {
    const f = FLOWS.find((x) => x.id === id)!;
    back.current = undefined;
    setView(f.view);
    setKey(undefined);
    setFlow(id);
    setStep(0);
    setPlaying(false);
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  };
  /* On a small screen the text covers the lower half. The lit parts of each step move into the free upper half. */
  useEffect(() => {
    const s = flowId ? FLOWS.find((f) => f.id === flowId)?.steps[step] : undefined;
    const on = s && [...(s.down ?? []), ...s.on];
    if (!on || large || innerWidth >= 900) return;
    const f = requestAnimationFrame(() => {
      const rects = on.flatMap((k) => boxEl(k)?.getBoundingClientRect() ?? []);
      if (!rects.length) return;
      const top = Math.min(...rects.map((r) => r.top));
      const bottom = Math.max(...rects.map((r) => r.bottom));
      const [from, to] = [92, (panel.current?.getBoundingClientRect().top || innerHeight - Math.min(innerHeight * 0.44, 440)) - 8];
      if (top >= from && bottom <= to) return;
      // If they don't all fit, the place that shows most of them counts, and at least the last one: that is where the step leads.
      const last = rects.at(-1)!;
      const starts = rects.map((r) => r.top).filter((t) => last.top >= t && last.bottom - t <= to - from);
      const count = (t: number) => rects.filter((r) => r.top >= t && r.bottom - t <= to - from).length;
      const best = starts.reduce((a, b) => (count(b) > count(a) ? b : a), last.top);
      const by = bottom - top <= to - from ? top - from - (to - from - bottom + top) / 2 : best - from;
      scrollBy({ top: by, behavior: calm() ? "auto" : "smooth" });
    });
    return () => cancelAnimationFrame(f);
  }, [flowId, step, large]);
  useEffect(() => {
    if (!playing || !flow) return;
    const t = setTimeout(() => {
      setStep(step + 1);
      if (step + 2 >= flow.steps.length) setPlaying(false);
    }, TIME);
    return () => clearTimeout(t);
  }, [playing, flow, step]);
  useEffect(() => {
    const q = new URLSearchParams(flowId ? { flow: flowId } : { ...(viewId !== "overview" && { view: viewId }), ...(part && { part: part.id }) }).toString();
    try {
      history.replaceState(history.state, "", `${location.pathname}${q ? `?${q}` : ""}${location.hash}`);
    } catch {
      /* the address stays as it is */
    }
  }, [viewId, part, flowId]);

  /* The large view covers the page. Everything else is out of reach while it is open. */
  useEffect(() => {
    if (!large) return;
    const el = root.current!,
      off: Element[] = [];
    for (let n: Element | null = el; n && n !== document.body; n = n.parentElement)
      for (const s of n.parentElement?.children ?? [])
        if (s !== n && !s.hasAttribute("inert") && !/^(SCRIPT|STYLE)$/.test(s.tagName)) {
          s.setAttribute("inert", "");
          off.push(s);
        }
    const over = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      off.forEach((s) => s.removeAttribute("inert"));
      document.documentElement.style.overflow = over;
    };
  }, [large]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (key || flowId) close();
      else if (large) setLarge(false);
    };
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [key, flowId, large, close]);

  /* Mouse, trackpad and fingers. A plain wheel or a finger moving up and down always scrolls the page, except in the large view. */
  const fingers = useRef(new Map<number, [number, number]>()),
    drag = useRef<{ x: number; y: number; moved: boolean; gap: number } | null>(null);
  const spot = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = canvas.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  useEffect(() => {
    const el = canvas.current!;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setStill(true);
        zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.004)), ...spot(e));
      } else if (large) {
        e.preventDefault();
        setStill(true);
        setAt((o) => keep({ ...o, x: o.x - e.deltaX, y: o.y - e.deltaY }));
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoom, keep, large]);
  const middle = () => {
    const p = [...fingers.current.values()],
      n = p.length;
    return { x: p.reduce((a, b) => a + b[0], 0) / n, y: p.reduce((a, b) => a + b[1], 0) / n, gap: n > 1 ? Math.hypot(p[0]![0] - p[1]![0], p[0]![1] - p[1]![1]) : 0 };
  };
  const down = (e: React.PointerEvent) => {
    if (e.button) return;
    fingers.current.set(e.pointerId, spot(e));
    drag.current = { ...middle(), moved: fingers.current.size > 1 };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !fingers.current.has(e.pointerId)) return;
    fingers.current.set(e.pointerId, spot(e));
    const m = middle();
    if (!d.moved) {
      if (Math.hypot(m.x - d.x, m.y - d.y) < 6) return;
      d.moved = true;
      canvas.current!.setPointerCapture?.(e.pointerId);
    }
    setStill(true);
    setAt((o) => {
      const r = d.gap && m.gap ? Math.min(Math.max((o.k * m.gap) / d.gap, fit), Math.max(MOST, fit)) / o.k : 1;
      return keep({ k: o.k * r, x: m.x - (d.x - o.x) * r, y: m.y - (d.y - o.y) * r });
    });
    drag.current = { ...m, moved: true };
  };
  const swallow = useRef(false);
  const up = (e: React.PointerEvent) => {
    fingers.current.delete(e.pointerId);
    if (drag.current?.moved) {
      swallow.current = true;
      setTimeout(() => {
        swallow.current = false;
      });
    }
    drag.current = fingers.current.size ? { ...middle(), moved: true } : null;
  };
  const keys = (e: React.KeyboardEvent) => {
    const id = (e.target as HTMLElement).dataset.key;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (DIRS[e.key] && id) {
      e.preventDefault();
      const n = neighbour(view, shape, id, DIRS[e.key]!);
      if (n) {
        reveal(n);
        boxEl(n)?.focus({ preventScroll: true });
      }
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      setStill(false);
      zoom(1.3);
    } else if (e.key === "-") {
      e.preventDefault();
      setStill(false);
      zoom(1 / 1.3);
    } else if (e.key === "0") {
      e.preventDefault();
      setStill(false);
      setAt(keep({ k: fit, x: 0, y: 0 }));
    }
  };

  /* What is lit. */
  const near = useMemo(() => new Set(part ? linksOf(part.id).map((l) => l.other) : []), [part]);
  const pairs = now?.move?.slice(1).map((to, i) => `${now.move![i]}>${to}`) ?? [];
  const lineOn = (k: string, a: { from: string; to: string }) => (now ? pairs.includes(k) : !!key && (a.from === key || a.to === key));
  const joined = new Set(lines.filter((l) => key && (l.arrow.from === key || l.arrow.to === key)).flatMap((l) => [l.arrow.from, l.arrow.to]));
  /** If a part stands here more than once, such as three nodes, only its drawn arrows count. */
  const drawn = (other: string) =>
    view.boxes.filter((b) => b.part === other).length > 1 &&
    lines.some((l) => {
      const [f, g] = [l.arrow.from, l.arrow.to].map((k) => view.boxes.find((b) => b.key === k)!.part);
      return (f === part?.id && g === other) || (g === part?.id && f === other);
    });
  const stateOf = (b: (typeof view.boxes)[number]) =>
    now?.down?.includes(b.key)
      ? "down"
      : now
        ? now.on.includes(b.key)
          ? "on"
          : "dim"
        : !key
          ? ""
          : b.key === key
            ? "on"
            : joined.has(b.key) || (near.has(b.part) && !drawn(b.part))
              ? "near"
              : "dim";
  const path = pairs
    .map((p) => lines.find((l) => l.key === p)?.d)
    .filter(Boolean)
    .map((d, i) => (i ? d!.replace(/^M/, "L") : d))
    .join("");
  const height = large ? undefined : Math.round(sh * fit);

  return (
    <div
      ref={root}
      className={`arch ${large ? "large" : ""} ${key || flowId ? "open" : ""}`}
      {...(large && { role: "dialog", "aria-modal": true, "aria-label": "Architecture, large view" })}
    >
      <div className="arch-bar">
        <div className="arch-views arch-pills" role="group" aria-label="Views">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" aria-pressed={v.id === viewId} onClick={() => show(v.id)}>
              {v.name}
            </button>
          ))}
        </div>
        <nav className="arch-where" aria-label="You are looking at">
          <ol>
            {LEVELS.map(([l, name]) => (
              <li key={l} className={view.scope.includes(l) ? "in" : ""}>
                <button type="button" onClick={() => open(l)}>
                  {name}
                  {view.scope.includes(l) && <span className="sr"> (part of this view)</span>}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      </div>
      <div className="arch-flows">
        <p className="label" id="arch-flows">
          Step by step
        </p>
        <div className="arch-pills" role="group" aria-labelledby="arch-flows">
          {FLOWS.map((f) => (
            <button key={f.id} type="button" aria-pressed={f.id === flowId} aria-label={f.question} title={f.question} onClick={() => (f.id === flowId ? close() : follow(f.id))}>
              {f.short}
            </button>
          ))}
        </div>
      </div>
      <div className="arch-stage">
        <div className="arch-left">
          <div
            ref={canvas}
            className={`arch-canvas ${still ? "" : "glide"} ${at.k > fit * 1.01 ? "zoomed" : ""}`}
            style={{ height }}
            role="group"
            aria-label={`${view.name}: ${view.boxes.length} components. Arrow keys move between them, Enter opens one.`}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onKeyDown={keys}
            onClickCapture={(e) => {
              if (swallow.current) {
                e.preventDefault();
                e.stopPropagation();
              }
            }}
          >
            <div className="arch-world" style={{ width: sw, height: sh, transform: `translate(${at.x}px, ${at.y}px) scale(${at.k})` }}>
              {view.frames.map((f) => {
                const r = f[shape];
                return (
                  <div key={f.name} className={`arch-frame l-${f.layer}`} style={{ left: r[0], top: r[1], width: r[2], height: r[3] }} />
                );
              })}
              <svg className={`arch-lines ${key || now ? "lit" : ""}`} width={sw} height={sh} viewBox={`0 0 ${sw} ${sh}`} aria-hidden>
                {lines.map((l) => {
                  const a = view.boxes.find((b) => b.key === l.arrow.from)!,
                    b = view.boxes.find((x) => x.key === l.arrow.to)!;
                  return (
                    <g key={l.key} className={`${lineOn(l.key, l.arrow) ? "on" : ""} ${linkOf(a.part, b.part)?.kind ?? ""}`}>
                      <path d={l.d} />
                      <path className="tip" d={l.head} />
                    </g>
                  );
                })}
                {path && !calm() && (
                  <circle key={`${flowId}${step}${shape}`} className="arch-dot" r="7">
                    <animateMotion dur={`${1.1 + pairs.length * 0.9}s`} repeatCount="indefinite" path={path} />
                  </circle>
                )}
              </svg>
              {/* The names of the groups lie over the lines, so that no line runs through a word. */}
              {view.frames.map((f) => (
                <span key={f.name} className={`arch-group l-${f.layer}`} style={f.right && shape === "wide" ? { left: f.wide[0] + f.wide[2] - 8, top: f.wide[1] + 3, transform: "translateX(-100%)" } : { left: f[shape][0] + 8, top: f[shape][1] + 3 }}>
                  {f.name}
                </span>
              ))}
              {view.boxes.map((b) => {
                const p = partOf(b.part),
                  r = b[shape],
                  st = stateOf(b),
                  role = now?.now?.[b.key];
                return (
                  <button
                    key={b.key}
                    type="button"
                    data-key={b.key}
                    className={`arch-box l-${p.layer} ${st}`}
                    style={{ left: r[0], top: r[1], width: r[2], height: r[3] }}
                    aria-pressed={b.key === key}
                    aria-label={`${b.label && b.label !== p.name ? `${b.label} (${p.name})` : p.name}. ${role ? `In this step: ${role}. ` : ""}${p.line}${st === "down" ? " Out of order in this step." : ""}`}
                    onClick={() => (b.key === key ? close() : pick(b.key))}
                    onFocus={() => reveal(b.key)}
                  >
                    <Glyph layer={p.layer} />
                    <span>{role ?? b.label ?? p.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="arch-tools">
            <div role="group" aria-label="Zoom">
              <button
                type="button"
                onClick={() => {
                  setStill(false);
                  zoom(1 / 1.4);
                }}
                disabled={at.k <= fit * 1.01}
              >
                <span aria-hidden>−</span>
                <span className="sr">Zoom out</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setStill(false);
                  setAt(keep({ k: fit, x: 0, y: 0 }));
                }}
              >
                Fit
              </button>
              <button
                type="button"
                onClick={() => {
                  setStill(false);
                  zoom(1.4);
                }}
              >
                <span aria-hidden>+</span>
                <span className="sr">Zoom in</span>
              </button>
            </div>
            <button type="button" onClick={() => setLarge(!large)}>
              {large ? "Close large view" : "Large view"}
            </button>
            <select aria-label="Go to a component" value="" onChange={(e) => open(e.target.value)}>
              <option value="" disabled>
                Find a component
              </option>
              {(Object.keys(LAYERS) as Layer[]).map((l) => (
                <optgroup key={l} label={LAYERS[l].name}>
                  {PARTS.filter((p) => p.layer === l).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <p className="small">
              <span className="fine">Drag to move. Hold Ctrl or ⌘ and scroll to zoom.</span>
              <span className="coarse">Zoom and move with two fingers.</span>
            </p>
          </div>
        </div>
        <aside ref={panel} className="arch-panel" aria-label="About the diagram" tabIndex={-1}>
          {flow ? (
            <FlowPanel
              flow={flow}
              step={step}
              go={(s) => {
                setPlaying(false);
                setStep(s);
              }}
              playing={playing}
              play={(on) => {
                if (on && step === flow.steps.length - 1) setStep(0);
                setPlaying(on);
              }}
              heading={heading}
              close={close}
            />
          ) : part ? (
            <PartPanel key={part.id} part={part} view={view} open={open} show={show} heading={heading} close={close} />
          ) : (
            <Intro view={view} />
          )}
        </aside>
      </div>
    </div>
  );
}
