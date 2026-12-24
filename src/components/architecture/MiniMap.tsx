import { partOf, viewOf } from "@/data/architecture/index.ts";
import { route } from "./geometry.ts";

/** The first view, small and without words, as a picture for the home page. */
export function MiniMap() {
  const v = viewOf("overview"), [w, h] = v.size.wide;
  return (
    <svg className="mini-map" viewBox={`0 0 ${w} ${h}`} aria-hidden>
      {v.frames.map((f) => (
        <rect key={f.name} className={`l-${f.layer} mini-frame`} x={f.wide[0]} y={f.wide[1]} width={f.wide[2]} height={f.wide[3]} rx="16" />
      ))}
      {route(v, "wide").map((l) => (
        <path key={l.key} d={l.d} />
      ))}
      {v.boxes.map((b) => (
        <rect key={b.key} className={`l-${partOf(b.part).layer}`} x={b.wide[0]} y={b.wide[1]} width={b.wide[2]} height={b.wide[3]} rx="12" />
      ))}
    </svg>
  );
}
