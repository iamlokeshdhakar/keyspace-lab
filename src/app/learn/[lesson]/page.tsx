import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Facts } from "@/components/Facts";
import { LessonScreen } from "@/components/Lesson";
import { content, lessonById } from "@/lib/content";
import { meta } from "@/lib/meta";

type Props = { params: Promise<{ lesson: string }> };
export const dynamicParams = false;
export const generateStaticParams = () => content.lessons.map((l) => ({ lesson: l.id }));
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return meta(`/learn/${(await params).lesson}`);
}
export default async function Page({ params }: Props) {
  const lesson = lessonById((await params).lesson);
  if (!lesson) notFound();
  return (
    <>
      <Facts path={`/learn/${lesson.id}`} />
      <LessonScreen key={lesson.id} lesson={lesson} baseline={content.baseline} />
    </>
  );
}
