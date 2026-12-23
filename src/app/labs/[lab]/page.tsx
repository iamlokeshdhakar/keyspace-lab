import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { labById, LABS } from "@/data/labs";
import { LabScreen } from "@/screens/Lists";

type Props = { params: Promise<{ lab: string }> };
export const dynamicParams = false;
export const generateStaticParams = () => LABS.map((l) => ({ lab: l.id }));
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const l = labById((await params).lab);
  return { title: l?.title, description: l?.blurb };
}
export default async function Page({ params }: Props) {
  const { lab } = await params;
  if (!labById(lab)) notFound();
  return <LabScreen key={lab} id={lab} />;
}
