import { labById } from "@/data/labs";

/** "Sketch bench: Cuckoo filter", so two versions of one lab on a page have different names. */
export function versionTitle(id: string, variant: string): string | undefined {
  const meta = labById(id);
  const name = meta?.variants?.find(([v]) => v === variant)?.[1] ?? meta?.variants?.[0]?.[1];
  return meta && name ? `${meta.title}: ${name}` : undefined;
}
