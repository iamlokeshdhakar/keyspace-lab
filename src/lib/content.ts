import raw from "@/data/lessons.generated.json";
import type { Content } from "./types";

/** Import this only from route files, so the whole course isn't sent with every page. */
export const content = raw as unknown as Content;
export const lessonById = (id: string) => content.lessons.find((l) => l.id === id);
