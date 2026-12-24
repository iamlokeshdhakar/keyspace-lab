import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isReady, MODULES } from "@/data/curriculum";
import { lessonById } from "@/lib/content";
import { pathIndex } from "@/lib/path";
import { ModuleScreen } from "@/screens/Module";

type Props = { params: Promise<{ module: string }> };
export const dynamicParams = false;
export const generateStaticParams = () => MODULES.filter(isReady).map((m) => ({ module: m.slug }));
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { module } = await params;
  const m = MODULES.find((x) => x.slug === module);
  return { title: m && `Module ${m.n}: ${m.title}`, description: m?.summary };
}
export default async function Page({ params }: Props) {
  const { module } = await params;
  const m = MODULES.find((x) => x.slug === module);
  if (!m) notFound();
  const lessons = pathIndex().filter((e) => e.module === m.n);
  return <ModuleScreen slug={m.slug} lessons={lessons.map((l) => ({ ...l, can: lessonById(l.id)!.objectives[0]! }))} />;
}
