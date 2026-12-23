/** Every word of the query has to be somewhere in the texts, in any order. An empty query matches all. */
export function matches(query: string, ...texts: (string | undefined)[]): boolean {
  const all = texts.join(" ").toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((w) => all.includes(w));
}
