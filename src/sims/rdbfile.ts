/**
 * The bytes of a small dump.rdb, after rdbSaveRio(), rdbSaveKeyValuePair() and rdbSaveRawString() in rdb.c.
 * Only texts and whole numbers as values, all in database 0.
 */
export interface FileKey {
  key: string;
  value: string;
  /** End time in milliseconds since 1970. */
  expireAt: number | null;
}
export interface Part {
  bytes: number[];
  what: string;
}
const enc = new TextEncoder();

/** A length: 6 bits, 14 bits or 32 bits. */
function len(n: number): number[] {
  if (n < 64) return [n];
  if (n < 16384) return [0x40 | (n >> 8), n & 255];
  return [0x80, (n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
}
/** A text. Whole numbers of up to 32 bits get a short form without the digits. */
export function rdbString(s: string): number[] {
  if (/^(0|-?[1-9]\d{0,9})$/.test(s)) {
    const n = Number(s);
    const le = (k: number) => Array.from({ length: k }, (_, i) => (n >> (8 * i)) & 255);
    if (n >= -128 && n <= 127) return [0xc0, ...le(1)];
    if (n >= -32768 && n <= 32767) return [0xc1, ...le(2)];
    if (n >= -2147483648 && n <= 2147483647) return [0xc2, ...le(4)];
  }
  const b = [...enc.encode(s)];
  return [...len(b.length), ...b];
}

const POLY = 0x95ac9329ac4bc9b5n;
const TABLE = Array.from({ length: 256 }, (_, i) => {
  let c = BigInt(i);
  for (let k = 0; k < 8; k++) c = c & 1n ? (c >> 1n) ^ POLY : c >> 1n;
  return c;
});
/** The CRC64 of Redis (crc64.c), as 8 bytes, lowest first. */
export function crc64(bytes: number[]): number[] {
  let c = 0n;
  for (const b of bytes) c = TABLE[Number((c ^ BigInt(b)) & 255n)] ^ (c >> 8n);
  return Array.from({ length: 8 }, (_, i) => Number((c >> BigInt(8 * i)) & 255n));
}

export function rdbFile(keys: FileKey[], o: { version: string; facts: [string, string][] }): Part[] {
  const parts: Part[] = [{ bytes: [...enc.encode(`REDIS${o.version}`)], what: `The letters REDIS${o.version}: this is a snapshot, in version ${Number(o.version)} of the format` }];
  for (const [k, v] of o.facts) parts.push({ bytes: [0xfa, ...rdbString(k), ...rdbString(v)], what: `FA: a fact about the server. ${k} is ${v}` });
  if (keys.length) {
    const ends = keys.filter((k) => k.expireAt !== null).length;
    parts.push({ bytes: [0xfe, 0], what: "FE: here begin the keys of database 0" });
    parts.push({ bytes: [0xfb, ...len(keys.length), ...len(ends)], what: `FB: there ${keys.length === 1 ? "is 1 key" : `are ${keys.length} keys`}, and ${ends} of them ${ends === 1 ? "has" : "have"} an end time` });
  }
  for (const k of keys) {
    if (k.expireAt !== null) {
      const t = BigInt(k.expireAt);
      parts.push({ bytes: [0xfc, ...Array.from({ length: 8 }, (_, i) => Number((t >> BigInt(8 * i)) & 255n))], what: `FC: the next key has an end time. The 8 bytes are the moment, in milliseconds` });
    }
    parts.push({ bytes: [0, ...rdbString(k.key), ...rdbString(k.value)], what: `00: the value is a text. Then come the name ${k.key} and the value ${k.value}` });
  }
  parts.push({ bytes: [0xff], what: "FF: the end of the data" });
  parts.push({ bytes: crc64(parts.flatMap((p) => p.bytes)), what: "The checksum: 8 bytes, calculated from everything above" });
  return parts;
}
export const hex = (bytes: number[]) => bytes.map((b) => b.toString(16).toUpperCase().padStart(2, "0")).join(" ");
/** What Redis does when it loads the file: calculate the checksum again and compare. */
export function intact(bytes: number[]): boolean {
  return hex(crc64(bytes.slice(0, -8))) === hex(bytes.slice(-8));
}
