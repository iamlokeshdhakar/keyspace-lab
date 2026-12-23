"use client";
import { useState } from "react";
import { Btn, LabFrame, Pick, Range, Seg, Stats } from "@/components/ui";
import type { Box, Shape } from "@/engine/ext/geohash";
import { useRedis } from "@/lib/useRedis";
import { cellBits, geoadd, look, PLACES, scoreBits, VIEW, type GeoView } from "@/sims/geolab";
import { Ran } from "../shared";

const W = 520;
const H = 500;
const x = (lon: number) => ((lon - VIEW.lon[0]) / (VIEW.lon[1] - VIEW.lon[0])) * W;
const y = (lat: number) => H - ((lat - VIEW.lat[0]) / (VIEW.lat[1] - VIEW.lat[0])) * H;
const rect = (b: Box) => ({ x: x(b.lon[0]), y: y(b.lat[1]), width: x(b.lon[1]) - x(b.lon[0]), height: y(b.lat[0]) - y(b.lat[1]) });
const START = { lon: 2.352, lat: 48.857, radius: 1500 };

function CityMap({ v, shape, chosen }: { v: GeoView; shape: Shape; chosen: string }) {
  const b = rect(v.bounds);
  return (
    <svg className="plot geo-map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Map with ${PLACES.length} cafés. ${v.cells} boxes read, ${v.candidates} cafés measured, ${v.hits.length} inside the area.`}>
      {v.areas.map((a) => {
        const r = rect(a.box);
        return (
          <g key={a.name}>
            <rect {...r} fill={a.skipped ? "none" : "var(--network-soft)"} opacity={a.skipped ? 1 : 0.55} stroke="var(--line-strong)" strokeDasharray={a.skipped ? "4 5" : undefined} />
            {r.x < W - 50 && r.x + r.width > 60 && r.y < H - 16 && r.y + r.height > 20 && <text className="area" x={Math.max(6, r.x + 6)} y={Math.max(16, r.y + 16)}>{a.skipped ? "not read" : a.name}</text>}
          </g>
        );
      })}
      {shape.by === "radius" ? (
        <ellipse cx={x(shape.lon)} cy={y(shape.lat)} rx={b.width / 2} ry={b.height / 2} fill="none" stroke="var(--accent)" strokeWidth={2.5} />
      ) : (
        <rect {...b} fill="none" stroke="var(--accent)" strokeWidth={2.5} />
      )}
      <path d={`M${x(shape.lon) - 7} ${y(shape.lat)}h14M${x(shape.lon)} ${y(shape.lat) - 7}v14`} stroke="var(--accent)" strokeWidth={2.5} />
      {PLACES.map((p) => {
        const s = v.state.get(p.ele);
        return (
          <g key={p.ele}>
            {s === "match" ? <circle cx={x(p.lon)} cy={y(p.lat)} r={6} fill="var(--accent)" /> : s === "candidate" ? <circle cx={x(p.lon)} cy={y(p.lat)} r={5.5} fill="var(--bg)" stroke="var(--ink)" strokeWidth={2} /> : <path d={`M${x(p.lon) - 4} ${y(p.lat) - 4}l8 8m0 -8l-8 8`} stroke="var(--ink-3)" strokeWidth={1.5} />}
            {p.ele === chosen && <text x={x(p.lon) + 9} y={y(p.lat) + 4}>{p.ele}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function GeoLab({ variant = "search" }: { variant?: string }) {
  const h = useRedis([geoadd()]);
  const [lon, setLon] = useState(START.lon);
  const [lat, setLat] = useState(START.lat);
  const [radius, setRadius] = useState(START.radius);
  const [by, setBy] = useState<"radius" | "box">("radius");
  const [who, setWho] = useState("cafe:1");
  const shape: Shape = by === "radius" ? { lon, lat, by, radius } : { lon, lat, by, width: 2 * radius, height: radius };
  const v = look(shape);
  const place = PLACES.find((p) => p.ele === who) ?? PLACES[0];
  const home = v.areas.find((a) => !a.skipped && place.score >= a.range[0] && place.score < a.range[1]);
  const size = v.areas[0].box;
  const cmd = `GEOSEARCH cafes FROMLONLAT ${lon} ${lat} ${by === "radius" ? `BYRADIUS ${radius} m` : `BYBOX ${2 * radius} ${radius} m`} ASC COUNT 5 WITHDIST`;
  const mark = 2 * v.step;
  return (
    <LabFrame id="geo" onReset={() => (h.reset(), setLon(START.lon), setLat(START.lat), setRadius(START.radius), setBy("radius"), setWho("cafe:1"))}>
      <div className="lab-split">
        <CityMap v={v} shape={shape} chosen={place.ele} />
        <div className="stack">
          <Seg named label="Area to search" value={by} options={[["radius", "Circle (BYRADIUS)"], ["box", "Rectangle (BYBOX)"]]} onChange={setBy} />
          <Range label={by === "radius" ? "Radius" : "Height (the width is twice as much)"} value={radius} min={200} max={5000} step={100} unit=" m" onChange={setRadius} />
          <Range label="Your place: west to east" value={lon} min={2.3} max={2.4} step={0.002} onChange={setLon} />
          <Range label="Your place: south to north" value={lat} min={48.82} max={48.89} step={0.001} onChange={setLat} />
          <div className="legend">
            <span><i style={{ background: "var(--accent)", borderRadius: "50%" }} />inside the area</span>
            <span><i style={{ border: "2px solid var(--ink)", borderRadius: "50%" }} />measured, but too far away</span>
            <span>× not read</span>
            <span><i style={{ background: "var(--network-soft)", border: "1px solid var(--line-strong)" }} />box that Redis reads</span>
            <span><i style={{ border: "1px dashed var(--ink)" }} />box that Redis leaves out</span>
          </div>
          <Btn kind="primary" onClick={() => h.run(cmd)}>Find the five nearest (GEOSEARCH)</Btn>
        </div>
      </div>
      <Stats
        items={[
          ["Boxes that Redis reads", `${v.cells} of 9`],
          ["Size of a box", `${((size.lat[1] - size.lat[0]) * 111.2).toFixed(1)} km high`],
          ["Cafés measured", v.candidates],
          ["Cafés inside the area", v.hits.length],
          ["Cafés not read", PLACES.length - v.candidates],
        ]}
      />
      <Ran last={h.last} />
      {variant !== "map" && (
        <div className="stack">
          <Pick label="Look at one café" value={place.ele} options={PLACES.map((p) => p.ele).sort((a, b) => Number(a.slice(5)) - Number(b.slice(5)))} onChange={setWho} />
          <div>
            <span className="cap">
              Its score is {place.score}. Here are its 52 bits: one from the longitude, one from the latitude, and so on. For this search only the first {mark} matter.
            </span>
            <div className="bits" role="img" aria-label={`Bits of the score of ${place.ele}`}>
              {scoreBits(place.score).map((b, i) => <i key={i} className={i < mark ? "hit" : b ? "on" : ""} title={i % 2 ? "latitude" : "longitude"}>{b}</i>)}
            </div>
          </div>
          <p style={{ margin: 0 }} aria-live="polite">
            {home
              ? `Its first ${mark} bits are ${cellBits(home.cell)}. All cafés in the box "${home.name}" begin like this. So Redis reads this café.`
              : `Its first ${mark} bits are different from those of all boxes in this search. So Redis doesn't read this café.`}
          </p>
        </div>
      )}
    </LabFrame>
  );
}
