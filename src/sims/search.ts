/**
 * A small search index: lists of words, tags and numbers, a part of the query syntax of dialect 2, BM25 scores,
 * nearest neighbours with filters, and rank fusion. The query language and the default numbers follow the
 * documentation of Redis Search. The products and their vectors are invented. How an index is built is in searchindex.ts.
 */
export interface Doc {
  id: string;
  title: string;
  /** A name for the map. */
  short: string;
  category: string;
  price: number;
  /** An invented embedding with two numbers: from quiet to loud, and from indoors to outdoors. */
  vec: [number, number];
}
export const DOCS: Doc[] = [
  { id: "p:1", title: "wireless headphones with noise cancelling", short: "headphones", category: "audio", price: 199, vec: [0.2, 0.42] },
  { id: "p:2", title: "wired headphones for the studio", short: "studio headphones", category: "audio", price: 89, vec: [0.26, 0.2] },
  { id: "p:3", title: "portable wireless speaker", short: "speaker", category: "audio", price: 59, vec: [0.72, 0.78] },
  { id: "p:4", title: "party speaker with a wireless microphone", short: "party speaker", category: "audio", price: 249, vec: [0.94, 0.62] },
  { id: "p:5", title: "wireless keyboard", short: "keyboard", category: "office", price: 49, vec: [0.36, 0.14] },
  { id: "p:6", title: "quiet mechanical keyboard for the office", short: "quiet keyboard", category: "office", price: 119, vec: [0.16, 0.1] },
  { id: "p:7", title: "noise machine for better sleep", short: "noise machine", category: "home", price: 39, vec: [0.1, 0.28] },
  { id: "p:8", title: "running earbuds, wireless and waterproof", short: "earbuds", category: "audio,sport", price: 79, vec: [0.42, 0.86] },
  { id: "p:9", title: "camping lantern with a small speaker", short: "lantern", category: "sport,home", price: 45, vec: [0.6, 0.94] },
  { id: "p:10", title: "studio microphone", short: "microphone", category: "audio", price: 149, vec: [0.5, 0.3] },
];
/** The default list from the documentation. */
export const STOPWORDS = new Set("a is the an and are as at be but by for if in into it no not of on or such that their then there these they this to was will with".split(" "));

export interface Posting {
  /** Internal number, given in the order of indexing. */
  doc: number;
  /** Word positions, which phrases need. */
  at: number[];
}
export interface Index {
  docs: Doc[];
  terms: Map<string, Posting[]>;
  tags: Map<string, number[]>;
  lengths: number[];
}
export const tokenize = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

export function buildIndex(docs: Doc[] = DOCS): Index {
  const terms = new Map<string, Posting[]>();
  const tags = new Map<string, number[]>();
  const lengths = docs.map((d, doc) => {
    const words = tokenize(d.title);
    words.forEach((w, at) => {
      if (STOPWORDS.has(w)) return;
      const list = terms.get(w) ?? [];
      const last = list[list.length - 1];
      if (last?.doc === doc) last.at.push(at);
      else list.push({ doc, at: [at] });
      terms.set(w, list);
    });
    for (const t of d.category.split(",")) tags.set(t.trim(), [...(tags.get(t.trim()) ?? []), doc]);
    return words.filter((w) => !STOPWORDS.has(w)).length;
  });
  return { docs, terms, tags, lengths };
}

/* --------------------------------------------------------------- query */

export type Node =
  | { t: "term"; term: string }
  | { t: "prefix"; prefix: string }
  | { t: "phrase"; terms: string[] }
  | { t: "tag"; values: string[] }
  | { t: "range"; min: number; max: number; minOpen: boolean; maxOpen: boolean }
  | { t: "and" | "or"; kids: Node[] }
  | { t: "not"; kid: Node }
  | { t: "all" };
export class QueryError extends Error {}
/** Only stop words were typed. */
export class EmptyQuery extends QueryError {}
const FIELDS: Record<string, "text" | "tag" | "numeric"> = { title: "text", category: "tag", price: "numeric" };

/** Parses the subset: words, "phrases", prefix*, -, |, ( ), @title:, @category:{a|b}, @price:[min max]. */
export function parseQuery(q: string): Node {
  const toks = q.match(/"[^"]*"?|@\w+:|\{[^}]*\}?|\[[^\]]*\]?|[()|]|-|\*|[^\s()|"@{}[\]*-]+\*?/g) ?? [];
  let i = 0;
  const bad = (near = toks[i] ?? "the end"): never => {
    throw new QueryError(`This part is not complete or not known here: ${near}`);
  };
  const words = (s: string): Node | null => {
    const ws = tokenize(s).filter((w) => !STOPWORDS.has(w));
    return ws.length === 0 ? null : ws.length === 1 ? { t: "term", term: ws[0] } : { t: "and", kids: ws.map((term) => ({ t: "term", term })) };
  };
  const atom = (): Node | null => {
    const t = toks[i++];
    if (t === undefined) return bad();
    if (t === "-") {
      const kid = atom();
      return kid && { t: "not", kid };
    }
    if (t === "(") {
      const e = union();
      if (toks[i++] !== ")") bad("a closing ) is missing");
      return e;
    }
    if (t[0] === '"') {
      const terms = tokenize(t).filter((w) => !STOPWORDS.has(w));
      return terms.length > 1 ? { t: "phrase", terms } : words(t);
    }
    if (t[0] === "@") {
      const field = t.slice(1, -1);
      const kind = FIELDS[field];
      if (!kind) throw new QueryError(`There is no field ${field} in this index. It has title, category and price.`);
      const v = toks[i];
      if (kind === "tag") {
        const m = /^\{([^}]+)\}$/.exec(v ?? "");
        if (!m) return bad();
        i++;
        return { t: "tag", values: m[1].split("|").map((x) => x.trim().toLowerCase()) };
      }
      if (kind === "numeric") {
        const m = /^\[\s*(\(?)([-+]?(?:inf|\d+(?:\.\d+)?))\s+(\(?)([-+]?(?:inf|\d+(?:\.\d+)?))\s*\]$/.exec(v ?? "");
        if (!m) return bad();
        i++;
        const n = (x: string) => (/inf/.test(x) ? (x[0] === "-" ? -Infinity : Infinity) : Number(x));
        return { t: "range", min: n(m[2]), max: n(m[4]), minOpen: !!m[1], maxOpen: !!m[3] };
      }
      // Text: the modifier covers the next word or group only.
      return atom();
    }
    if (/^[{[)|]/.test(t)) return bad(t);
    if (t === "*") return { t: "all" };
    if (t.endsWith("*")) {
      const prefix = t.slice(0, -1).toLowerCase();
      if (prefix.length < 2) throw new QueryError("Type at least 2 letters before the star. Redis has the same limit (search-min-prefix).");
      return { t: "prefix", prefix };
    }
    return words(t);
  };
  const intersect = (): Node | null => {
    const kids: Node[] = [];
    while (i < toks.length && toks[i] !== "|" && toks[i] !== ")") {
      const a = atom();
      if (a) kids.push(...(a.t === "and" ? a.kids : [a]));
    }
    return kids.length === 0 ? null : kids.length === 1 ? kids[0] : { t: "and", kids };
  };
  const union = (): Node | null => {
    const kids: Node[] = [];
    do {
      const a = intersect();
      if (a) kids.push(a);
    } while (toks[i] === "|" && ++i);
    return kids.length === 0 ? null : kids.length === 1 ? kids[0] : { t: "or", kids };
  };
  const out = union();
  if (i < toks.length) bad();
  if (!out) throw new EmptyQuery("Nothing is left to search for. Redis leaves out stop words such as the, for and with.");
  return out;
}

/** The plan as FT.EXPLAIN prints it, without the additions stemming would make. */
export function explain(n: Node, pad = ""): string {
  const wrap = (name: string, kids: Node[]) => `${pad}${name} {\n${kids.map((k) => explain(k, `${pad}  `)).join("\n")}\n${pad}}`;
  switch (n.t) {
    case "term":
      return pad + n.term;
    case "prefix":
      return `${pad}PREFIX{${n.prefix}*}`;
    case "phrase":
      return wrap("EXACT", n.terms.map((term) => ({ t: "term", term })));
    case "tag":
      return wrap("TAG:@category", n.values.map((term) => ({ t: "term", term })));
    case "range":
      return `${pad}NUMERIC {${n.min.toFixed(6).replace("Infinity", "inf")} ${n.minOpen ? "<" : "<="} @price ${n.maxOpen ? "<" : "<="} ${n.max.toFixed(6).replace("Infinity", "inf")}}`;
    case "all":
      return `${pad}<WILDCARD>`;
    case "not":
      return wrap("NOT", [n.kid]);
    default:
      return wrap(n.t === "and" ? "INTERSECT" : "UNION", n.kids);
  }
}

/** Words of a query that are in no title, though a title has the same word with or without an s. Stemming would find it. */
export function nearMiss(ix: Index, n: Node): [string, string] | null {
  if (n.t === "term") {
    if (ix.terms.has(n.term)) return null;
    const other = n.term.endsWith("s") ? n.term.slice(0, -1) : `${n.term}s`;
    return ix.terms.has(other) ? [n.term, other] : null;
  }
  for (const k of n.t === "and" || n.t === "or" ? n.kids : n.t === "not" ? [n.kid] : []) {
    const m = nearMiss(ix, k);
    if (m) return m;
  }
  return null;
}

/** A list that took part, for the picture. */
export interface Used {
  label: string;
  docs: number[];
}
export interface Hit {
  doc: number;
  score: number;
  parts: { term: string; tf: number; idf: number; score: number }[];
}
export const K1 = 1.2;
export const B = 0.75;
export const idf = (total: number, containing: number) => Math.log(1 + (total - containing + 0.5) / (containing + 0.5));

export function search(ix: Index, q: string): { plan: Node; hits: Hit[]; used: Used[] } {
  const plan = parseQuery(q);
  const every = ix.docs.map((_, i) => i);
  const used: Used[] = [];
  const scored = new Set<string>();
  const list = (label: string, docs: number[]) => {
    if (!used.some((u) => u.label === label)) used.push({ label, docs });
    return docs;
  };
  const postings = (term: string) => (ix.terms.get(term) ?? []).map((p) => p.doc);
  const run = (n: Node, positive = true): number[] => {
    switch (n.t) {
      case "all":
        return every;
      case "term":
        if (positive) scored.add(n.term);
        return list(n.term, postings(n.term));
      case "prefix": {
        const terms = [...ix.terms.keys()].filter((t) => t.startsWith(n.prefix)).sort();
        const docs = new Set(terms.flatMap((t) => (positive && scored.add(t), list(t, postings(t)))));
        return every.filter((d) => docs.has(d));
      }
      case "phrase":
        n.terms.forEach((t) => (positive && scored.add(t), list(t, postings(t))));
        return every.filter((d) => {
          const at = n.terms.map((t) => ix.terms.get(t)?.find((p) => p.doc === d)?.at ?? []);
          return at[0].some((start) => at.every((ps, k) => ps.includes(start + k)));
        });
      case "tag": {
        const docs = new Set(n.values.flatMap((v) => list(`{${v}}`, ix.tags.get(v) ?? [])));
        return every.filter((d) => docs.has(d));
      }
      case "range":
        return list(
          "price",
          every.filter((d) => {
            const p = ix.docs[d].price;
            return (n.minOpen ? p > n.min : p >= n.min) && (n.maxOpen ? p < n.max : p <= n.max);
          }),
        );
      case "and":
        return n.kids.map((k) => run(k, positive)).reduce((a, b) => a.filter((d) => b.includes(d)));
      case "or": {
        const docs = new Set(n.kids.flatMap((k) => run(k, positive)));
        return every.filter((d) => docs.has(d));
      }
      case "not": {
        const out = new Set(run(n.kid, false));
        return every.filter((d) => !out.has(d));
      }
    }
  };
  const docs = run(plan);
  const avg = ix.lengths.reduce((a, b) => a + b, 0) / ix.docs.length;
  const hits = docs.map((doc): Hit => {
    const parts = [...scored].flatMap((term) => {
      const ps = ix.terms.get(term) ?? [];
      const tf = ps.find((p) => p.doc === doc)?.at.length ?? 0;
      if (!tf) return [];
      const w = idf(ix.docs.length, ps.length);
      return [{ term, tf, idf: w, score: (w * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * ix.lengths[doc]) / avg)) }];
    });
    return { doc, parts, score: parts.reduce((n, p) => n + p.score, 0) };
  });
  return { plan, used, hits: hits.sort((x, y) => y.score - x.score || x.doc - y.doc) };
}

/* ------------------------------------------------------------- vectors */

/** L2 in the query engine is the squared distance. */
export const l2 = (a: readonly number[], b: readonly number[]) => a.reduce((n, x, i) => n + (x - b[i]) ** 2, 0);
export interface KnnResult {
  /** Doc numbers, nearest first. */
  found: number[];
  distances: number;
  batches: number[][];
}
export type FilterMode = "adhoc" | "batches" | "after";

/**
 * K nearest neighbours with a filter. "adhoc" measures every document that passes; "batches" takes
 * the nearest ones in batches and checks them; "after" is the mistake of filtering K results in the application.
 */
export function knn(docs: Doc[], q: [number, number], k: number, pass: (d: Doc) => boolean, mode: FilterMode, batch = k): KnnResult {
  const near = docs.map((d, i) => ({ i, d: l2(d.vec, q) })).sort((a, b) => a.d - b.d || a.i - b.i).map((x) => x.i);
  const ok = near.filter((i) => pass(docs[i]));
  if (mode === "adhoc") return { found: ok.slice(0, k), distances: ok.length, batches: [] };
  if (mode === "after") return { found: near.slice(0, k).filter((i) => pass(docs[i])), distances: docs.length, batches: [near.slice(0, k)] };
  const batches: number[][] = [];
  const found: number[] = [];
  for (let at = 0; at < near.length && found.length < k; at += batch) {
    const b = near.slice(at, at + batch);
    batches.push(b);
    found.push(...b.filter((i) => pass(docs[i])));
  }
  return { found: found.slice(0, k), distances: docs.length, batches };
}

/** Reciprocal rank fusion, the default of FT.HYBRID: window 20, constant 60. */
export function rrf(lists: number[][], constant = 60, window = 20): { doc: number; score: number; ranks: (number | null)[] }[] {
  const docs = [...new Set(lists.flatMap((l) => l.slice(0, window)))];
  return docs
    .map((doc) => {
      const ranks = lists.map((l) => {
        const r = l.slice(0, window).indexOf(doc);
        return r === -1 ? null : r + 1;
      });
      return { doc, ranks, score: ranks.reduce<number>((n, r) => n + (r === null ? 0 : 1 / (constant + r)), 0) };
    })
    .sort((a, b) => b.score - a.score || a.doc - b.doc);
}

/* ------------------------------------------------------ semantic cache */

export interface Prompt {
  text: string;
  /** The nearest cached question, and how similar an embedding model might find it. */
  cached: string;
  similarity: number;
  /** Would the cached answer be right? */
  same: boolean;
  /** Belongs to another customer than the cached entry. */
  otherTenant?: boolean;
}
export const PROMPTS: Prompt[] = [
  { text: "How do I reset my password?", cached: "How do I reset my password?", similarity: 1, same: true },
  { text: "I forgot my password, how can I change it?", cached: "How do I reset my password?", similarity: 0.93, same: true },
  { text: "How do I reset my PIN?", cached: "How do I reset my password?", similarity: 0.91, same: false },
  { text: "password reset not working??", cached: "How do I reset my password?", similarity: 0.86, same: true },
  { text: "What does the Pro plan cost?", cached: "What is the price of Pro?", similarity: 0.95, same: true },
  { text: "What does the Team plan cost?", cached: "What is the price of Pro?", similarity: 0.9, same: false },
  { text: "how much is pro per year", cached: "What is the price of Pro?", similarity: 0.88, same: true },
  { text: "What is the status of my order?", cached: "What is the status of my order?", similarity: 1, same: false, otherTenant: true },
  { text: "Can I cancel my subscription?", cached: "How do I cancel my plan?", similarity: 0.89, same: true },
  { text: "Can I not cancel my subscription?", cached: "How do I cancel my plan?", similarity: 0.87, same: false },
  { text: "Which countries do you ship to?", cached: "What is the price of Pro?", similarity: 0.61, same: false },
  { text: "Do you ship to Norway?", cached: "How do I cancel my plan?", similarity: 0.58, same: false },
];
export type Verdict = "hit" | "false" | "miss";
/** With the filter by customer, an answer that belongs to somebody else is not found at all. */
export const judge = (p: Prompt, threshold: number, byTenant: boolean, stale: boolean): Verdict => {
  if (p.similarity < threshold || (byTenant && p.otherTenant)) return "miss";
  return p.same && !(stale && p.cached.includes("price")) ? "hit" : "false";
};
