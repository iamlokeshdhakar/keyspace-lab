export interface QuizQuestion {
  q: string;
  options: { text: string; ok: boolean }[];
  why: string;
}
export type Block =
  | { t: "p"; text: string }
  | { t: "ul" | "ol"; start?: number; items: string[] }
  | { t: "code"; lang: string; text: string }
  | { t: "table"; head: string[]; rows: string[][] }
  | { t: "lab"; id: string; opts: string }
  | { t: "challenge"; id: string }
  | { t: "reveal"; title: string; blocks: Block[] }
  | { t: "note"; tone: string; text: string }
  | { t: "quiz"; questions: QuizQuestion[] };
export type Ref = { kind: "src"; file: string; symbol: string; line: number; note: string; url: string } | { kind: "doc"; url: string; note: string };
export interface Lesson {
  id: string;
  title: string;
  minutes: number;
  /** Two or three plain sentences: what the lesson says. */
  summary: string;
  objectives: string[];
  /** Ids of glossary terms. */
  concepts: string[];
  versions: string | null;
  sections: { kind: string; title: string; blocks: Block[] }[];
  refs: Ref[];
}
export interface Term {
  id: string;
  term: string;
  also: string[];
  def: string;
  ex?: string;
  group: string;
  lessons: string[];
}
export interface AtlasGroup {
  title: string;
  about: string;
  lessons: string[];
  items: { file: string; symbol: string; what: string; line: number; url: string }[];
}
export interface Content {
  baseline: string;
  lessons: Lesson[];
  atlas: AtlasGroup[];
}
