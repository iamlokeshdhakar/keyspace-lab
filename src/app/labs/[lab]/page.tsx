import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Facts } from "@/components/Facts";
import { labById, LABS } from "@/data/labs";
import { meta } from "@/lib/meta";
import { LabScreen } from "@/screens/Lists";

type Props = { params: Promise<{ lab: string }> };
export const dynamicParams = false;
export const generateStaticParams = () => LABS.map((l) => ({ lab: l.id }));
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return meta(`/labs/${(await params).lab}`);
}
export default async function Page({ params }: Props) {
  const { lab } = await params;
  if (!labById(lab)) notFound();
  return (
    <>
      <Facts path={`/labs/${lab}`} />
      <LabScreen key={lab} id={lab} />
    </>
  );
}
