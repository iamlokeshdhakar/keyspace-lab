import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LessonScreen } from "@/components/Lesson";
import { content, lessonById } from "@/lib/content";

type Props = { params: Promise<{ lesson: string }> };
export const dynamicParams = false;
export const generateStaticParams = () => content.lessons.map((l) => ({ lesson: l.id }));
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const l = lessonById((await params).lesson);
  return { title: l?.title, description: l?.summary.replace(/[*`]|\[([^\]]+)\]\([^)]+\)/g, "$1") };
}
export default async function Page({ params }: Props) {
  const lesson = lessonById((await params).lesson);
  if (!lesson) notFound();
  return <LessonScreen key={lesson.id} lesson={lesson} baseline={content.baseline} />;
}
