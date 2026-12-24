import { LINKS } from "./links.ts";
import { ACCESS } from "./parts/access.ts";
import { DISK } from "./parts/disk.ts";
import { ENGINE } from "./parts/engine.ts";
import { KEYSPACE } from "./parts/keyspace.ts";
import { MEMORY } from "./parts/memory.ts";
import { PROGRAMS } from "./parts/programs.ts";
import { SERVERS } from "./parts/servers.ts";
import { TYPES } from "./parts/types.ts";
import { FLOWS } from "./flows.ts";
import { GAPS } from "./gaps.ts";
import { VIEWS } from "./views.ts";
import type { Fact, Link, Part } from "./types.ts";

export const PARTS: Part[] = [...ACCESS, ...ENGINE, ...KEYSPACE, ...TYPES, ...MEMORY, ...DISK, ...SERVERS, ...PROGRAMS];
const byId = new Map(PARTS.map((p) => [p.id, p]));
export const partOf = (id: string) => byId.get(id)!;
export const viewOf = (id: string) => VIEWS.find((v) => v.id === id)!;
export const linkOf = (from: string, to: string): Link | undefined => LINKS.find((l) => l.from === from && l.to === to);
/** The connections of a part, with the direction as seen from it. */
export const linksOf = (id: string) => LINKS.flatMap((l) => (l.from === id ? [{ link: l, other: l.to, out: true }] : l.to === id ? [{ link: l, other: l.from, out: false }] : []));
/** The sections of the panel that hold statements, in their order. */
export const FACTS = [
  ["what", "What it is"],
  ["why", "Why Redis needs it"],
  ["how", "How it works"],
  ["inside", "What is inside"],
  ["mind", "Performance and design"],
] as const;
export const factsOf = (p: Part): Fact[] => FACTS.flatMap(([k]) => p[k]);
export const everyFact = (): Fact[] => [...PARTS.flatMap(factsOf), ...FLOWS.flatMap((x) => x.steps.flatMap((s) => s.facts))];
/** All sources of a part, each once: from its statements and its connections. */
export const sourcesOf = (p: Part): string[] => [...new Set([...factsOf(p).flatMap((x) => x.src), ...linksOf(p.id).flatMap((l) => l.link.src)])];
export { FLOWS, GAPS, LINKS, VIEWS };
