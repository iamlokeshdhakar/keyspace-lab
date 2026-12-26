/** "1 server", "2 servers", "1,000 servers". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** Puts commas into long numbers with a unit: "2446 ms" becomes "2,446 ms". Commands, IDs and years stay as they are. */
export const grouped = (text: string) => text.replace(/(?<![\w.,:/-])\d{4,}(?= (?:ms|s|B|KB|MB|GB|TB|bytes|minutes|seconds|points|orders|visits|queries|requests|reads)\b)/g, (d) => Number(d).toLocaleString("en-US"));
