import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { isValidElement, type ReactNode } from "react";
import { Art } from "@/components/Art";
import type { Hue } from "@/data/look";
import type { PageInfo } from "./pages";

/** The pictures of shared links, 1200 by 630. The build draws them, so the colours stand here once more; they are those of globals.css. */
const CREAM = "#f2eee7";
const INK = "#22221f";
const NIGHT = "#20201f";
const BLUE = "#3149d8";
const PAPER: Record<Hue, string> = { coral: "#ffab95", leaf: "#c8db9b", lilac: "#c5c0ed", mustard: "#e9cb87", peach: "#f3c7aa" };

const font = (file: string) => readFile(path.join(process.cwd(), "node_modules/@fontsource", file));
let loaded: Promise<{ name: string; weight: 500 | 800; data: Buffer }[]> | undefined;
const fonts = () =>
  (loaded ??= Promise.all([
    font("manrope/files/manrope-latin-800-normal.woff").then((data) => ({ name: "Manrope", weight: 800 as const, data })),
    font("manrope/files/manrope-latin-500-normal.woff").then((data) => ({ name: "Manrope", weight: 500 as const, data })),
    font("dm-sans/files/dm-sans-latin-500-normal.woff").then((data) => ({ name: "DM Sans", weight: 500 as const, data })),
  ]));

/** The drawings are React elements. Here they are written out as an SVG file, because the pictures are drawn outside a browser. */
const attribute = (k: string) => (k === "viewBox" ? k : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));
function svg(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(svg).join("");
  if (!isValidElement<Record<string, unknown>>(node)) return "";
  const { children, ...rest } = node.props;
  if (typeof node.type === "function") return svg((node.type as (p: object) => ReactNode)(node.props));
  const inner = svg(children as ReactNode);
  if (typeof node.type !== "string") return inner;
  const attributes = Object.entries(rest).filter(([k]) => !/^(className|focusable|aria-)/.test(k));
  return `<${node.type} ${attributes.map(([k, v]) => `${attribute(k)}="${String(v)}"`).join(" ")}>${inner}</${node.type}>`;
}
export function drawing(name: string, color: string): string {
  const file = svg(<Art name={name} />)
    .replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="440" height="440" ')
    .replace(/stroke-width="[^"]*"/, 'stroke-width="1"')
    .replaceAll("currentColor", color);
  return `data:image/svg+xml;base64,${Buffer.from(file).toString("base64")}`;
}

const stopped = (t: string) => (/[.?!]$/.test(t) ? t : `${t}.`);

/** The colour, the drawing and the heading of a page. Labs stand on night, like their tiles on the site. */
export async function picture(p: PageInfo) {
  const lab = p.kind === "lab";
  const text = lab ? CREAM : INK;
  const longest = Math.max(...p.heading[0].split(" ").map((w) => w.length));
  const size = p.heading[0].length > 44 || longest > 14 ? 58 : p.heading[0].length > 24 || longest > 11 ? 68 : 84;
  return new ImageResponse(
    (
      <div style={{ width: 1200, height: 630, display: "flex", alignItems: "center", justifyContent: "space-between", background: lab ? NIGHT : PAPER[p.hue], color: text, fontFamily: "DM Sans", padding: "56px 64px" }}>
        <div style={{ width: 600, height: 518, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 26, fontWeight: 500 }}>{p.kind === "home" ? p.label : `Learn Redis / ${p.label}`}</div>
          <div style={{ display: "flex", flexDirection: "column", fontFamily: "Manrope" }}>
            <div style={{ display: "flex", fontWeight: 800, fontSize: size, lineHeight: 1.04, letterSpacing: -size * 0.05 }}>{stopped(p.heading[0])}</div>
            <div style={{ display: "flex", marginTop: 20, fontWeight: 500, fontSize: 36, lineHeight: 1.2, letterSpacing: -1.2 }}>{stopped(p.heading[1])}</div>
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", fontFamily: "Manrope", fontWeight: 800, fontSize: 40, lineHeight: 1, letterSpacing: -2 }}>
            keyspace
            <div style={{ width: 9, height: 9, marginLeft: 5, marginBottom: 6, background: lab ? "#a89ff1" : BLUE }} />
          </div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
        <img width={440} height={440} src={drawing(p.art, lab ? PAPER[p.hue] : text)} />
      </div>
    ),
    { width: 1200, height: 630, fonts: await fonts() },
  );
}
