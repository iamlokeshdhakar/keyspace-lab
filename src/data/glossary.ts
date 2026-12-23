import type { Term } from "@/lib/types";
import raw from "./glossary.generated.json";

/** The words of the course in plain English. They are written in content/glossary/*.md. */
export const GLOSSARY = raw as Term[];
const BY_ID = new Map(GLOSSARY.map((t) => [t.id, t]));
export const termById = (id: string) => BY_ID.get(id);
