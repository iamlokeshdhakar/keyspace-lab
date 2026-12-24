"use client";
import Link from "next/link";
import { LABS, type LabMeta } from "@/data/labs";
import { labLook } from "@/data/look";
import { useProgress } from "@/lib/progress";
import { Art } from "./Art";
import { Title, two } from "./brand";

/** A lab as a dark tile: drawing, name, one sentence. */
export function LabTile({ lab }: { lab: LabMeta }) {
  const used = !!useProgress().labs[lab.id];
  return (
    <Link className="tile" href={`/labs/${lab.id}`}>
      <span className="tile-top" aria-hidden>
        <span>{two(LABS.findIndex((l) => l.id === lab.id) + 1)}</span>
        <span>↗</span>
      </span>
      <Art name={labLook(lab.id).art} />
      <h3 className="tile-name">
        <Title text={lab.title} />
      </h3>
      <span className="small">{lab.blurb}</span>
      <span className="meta-label">
        {lab.mode}
        {used && ", used"}
      </span>
    </Link>
  );
}

/** The way on, at the end of a page. */
export function UpNext({ href, label, title, light }: { href: string; label: string; title: string; light: string }) {
  return (
    <section className="band dark">
      <Link className="upnext" href={href}>
        <span className="meta-label">{label}</span>
        <span className="pair">
          <Title text={title} light={light} />
        </span>
        <span className="circle xl" aria-hidden>
          →
        </span>
      </Link>
    </section>
  );
}
