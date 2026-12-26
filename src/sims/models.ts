/** Ways to store the same thing. Each model is a list of real commands, run and weighed in the simulator. */
import { MiniRedis } from "@/engine/redis";
import { encodeCommand, encodeReply, formatReply, type Reply } from "@/engine/reply";
import { makeRng } from "@/engine/util";

export interface Model {
  id: string;
  name: string;
  /** Commands that store the data, for a size. */
  load: (n: number) => string[][];
  /** What the application sends to answer the common question. */
  read: (n: number) => string[][];
  /** What it sends to change one thing. */
  update: (n: number) => string[][];
  /** The rest of the update, done by the application or by nobody. */
  gap?: string;
  breaks: string;
}
export interface Case {
  id: string;
  name: string;
  unit: string;
  sizes: number[];
  question: string;
  change: string;
  models: Model[];
}

const range = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
const field = (i: number) => ["name", "email", "city", "plan", "lang", "theme"][i] ?? `attr${i}`;
const value = (i: number) => ["Ada Lovelace", "ada@example.com", "London", "pro", "en", "dark"][i] ?? `value-${i}`;
const profile = (n: number) => JSON.stringify(Object.fromEntries(range(n, (i) => [field(i), value(i)])));
const sku = (i: number) => `sku:${10400 + i * 37}`;
const cart = (n: number, extra = 0) => JSON.stringify(Object.fromEntries(range(n, (i) => [sku(i), 1 + (i % 3) + (i === 0 ? extra : 0)])));
const post = (i: number) => String(884000 + i * 13);
const at = (i: number) => String(1_760_000_000_000 + i * 60_000);
const session = (i: number) => `${(i * 2654435761 % 4294967296).toString(16).padStart(8, "0")}`;
/** User numbers handed out close together, or spread over eight million. */
const dense = (n: number) => range(n, (i) => i * 2);
const sparse = (n: number) => {
  const rng = makeRng(11);
  const ids = new Set<number>([7_999_999]);
  while (ids.size < n) ids.add(Math.floor(rng() * 8_000_000));
  return [...ids];
};
const pushAll = (key: string, cmd: string, xs: string[], step = 500) => range(Math.ceil(xs.length / step), (i) => [cmd, key, ...xs.slice(i * step, (i + 1) * step)]);

export const CASES: Case[] = [
  {
    id: "profile", name: "User profile", unit: "fields", sizes: [6, 20, 100], question: "Show the name and the plan", change: "Change the plan",
    models: [
      { id: "hash", name: "One hash", load: (n) => [["HSET", "user:1", ...range(n, (i) => [field(i), value(i)]).flat()]], read: () => [["HMGET", "user:1", "name", "plan"]], update: () => [["HSET", "user:1", "plan", "team"]], breaks: "A field can hold only text or a number. A list of addresses needs a key of its own, or the type JSON." },
      { id: "json", name: "One string of JSON", load: (n) => [["SET", "user:1", profile(n)]], read: () => [["GET", "user:1"]], update: (n) => [["GET", "user:1"], ["SET", "user:1", profile(n).replace('"pro"', '"team"')]], gap: "Your program changes the text between GET and SET. If a second program does the same at this moment, one of the two changes is lost.", breaks: "Redis sends the whole text for every read and every change." },
      { id: "keys", name: "One key for each field", load: (n) => range(n, (i) => ["SET", `user:1:${field(i)}`, value(i)]), read: () => [["MGET", "user:1:name", "user:1:plan"]], update: () => [["SET", "user:1:plan", "team"]], breaks: "Every key needs extra memory. To delete a user, you have to name every single key." },
    ],
  },
  {
    id: "cart", name: "Shopping cart", unit: "products", sizes: [5, 30, 200], question: "Show the whole cart", change: "One more of the first product",
    models: [
      { id: "hash", name: "Hash: product to quantity", load: (n) => [["HSET", "cart:7", ...range(n, (i) => [sku(i), String(1 + (i % 3))]).flat()]], read: () => [["HGETALL", "cart:7"]], update: () => [["HINCRBY", "cart:7", sku(0), "1"]], breaks: "A large hash gives back its fields in no fixed order. If your page needs an order, store it too." },
      { id: "json", name: "String of JSON", load: (n) => [["SET", "cart:7", cart(n)]], read: () => [["GET", "cart:7"]], update: (n) => [["GET", "cart:7"], ["SET", "cart:7", cart(n, 1)]], gap: "If two browser tabs add something at the same moment, both read the old cart. One of the two changes is lost.", breaks: "To change one number, you have to write the whole cart again." },
      { id: "list", name: "List: one element for each piece", load: (n) => [["RPUSH", "cart:7", ...range(n, (i) => range(1 + (i % 3), () => sku(i))).flat()]], read: () => [["LRANGE", "cart:7", "0", "-1"]], update: () => [["RPUSH", "cart:7", sku(0)]], breaks: "Your program has to count how often a product is in the list. To remove a product, Redis has to search the list." },
    ],
  },
  {
    id: "feed", name: "Newest posts", unit: "posts", sizes: [20, 200, 1000], question: "The ten newest", change: "Add a post, drop the oldest",
    models: [
      { id: "list", name: "List of post IDs", load: (n) => pushAll("feed:7", "LPUSH", range(n, post)), read: () => [["LRANGE", "feed:7", "0", "9"]], update: (n) => [["LPUSH", "feed:7", post(n)], ["LTRIM", "feed:7", "0", String(n - 1)]], breaks: "The same post can be in the list twice. If a post arrives late, it is hard to put it in the right place." },
      { id: "zset", name: "Sorted set by time", load: (n) => range(Math.ceil(n / 250), (k) => ["ZADD", "feed:7", ...range(Math.min(250, n - k * 250), (i) => [at(k * 250 + i), post(k * 250 + i)]).flat()]), read: () => [["ZRANGE", "feed:7", "0", "9", "REV"]], update: (n) => [["ZADD", "feed:7", at(n), post(n)], ["ZREMRANGEBYRANK", "feed:7", "0", String(-n - 1)]], breaks: "With thousands of posts it needs the most memory. In return, each post is in it only once, and you can read by time." },
      { id: "stream", name: "Stream", load: (n) => range(n, (i) => ["XADD", "feed:7", `${at(i)}-0`, "post", post(i)]), read: () => [["XREVRANGE", "feed:7", "+", "-", "COUNT", "10"]], update: (n) => [["XADD", "feed:7", "MAXLEN", "~", String(n), `${at(n)}-0`, "post", post(n)]], breaks: "You can find an entry only by its ID in the stream, not by the number of the post. The limit with ~ is not exact, so the stream can hold some more posts." },
    ],
  },
  {
    id: "visitors", name: "Unique visitors", unit: "visitors", sizes: [100, 1000, 10000], question: "How many were here today?", change: "One visitor arrives",
    models: [
      { id: "set", name: "Set of user IDs", load: (n) => pushAll("seen:mon", "SADD", dense(n).map(String)), read: () => [["SCARD", "seen:mon"]], update: () => [["SADD", "seen:mon", "31"]], breaks: "It needs more memory for every new visitor. In return, the number is exact, and you can ask who was there." },
      { id: "bitmap", name: "Bitmap, small user numbers", load: (n) => dense(n).map((i) => ["SETBIT", "seen:mon", String(i), "1"]), read: () => [["BITCOUNT", "seen:mon"]], update: () => [["SETBIT", "seen:mon", "31", "1"]], breaks: "Every user needs a small whole number. It doesn't work with names or random IDs." },
      { id: "sparse", name: "Bitmap, large user numbers", load: (n) => { const ids = sparse(n); return range(Math.ceil(n / 500), (k) => ["BITFIELD", "seen:mon", ...ids.slice(k * 500, (k + 1) * 500).flatMap((i) => ["SET", "u1", String(i), "1"])]); }, read: () => [["BITCOUNT", "seen:mon"]], update: () => [["SETBIT", "seen:mon", "31", "1"]], breaks: "The value must reach up to the highest number. So 100 visitors need as much memory as eight million." },
      { id: "hll", name: "HyperLogLog", load: (n) => pushAll("seen:mon", "PFADD", dense(n).map(String)), read: () => [["PFCOUNT", "seen:mon"]], update: () => [["PFADD", "seen:mon", "31"]], breaks: "The number is only about right. You can't ask who was there, and you can't remove anybody." },
    ],
  },
  {
    id: "sessions", name: "Login sessions", unit: "sessions", sizes: [10, 200, 1000], question: "Who is this session?", change: "Record the last page",
    models: [
      { id: "hash", name: "One hash for each session", load: (n) => range(n, (i) => [["HSET", `sess:${session(i)}`, "user", String(i), "role", "member", "page", "/home"], ["EXPIRE", `sess:${session(i)}`, "1800"]]).flat(), read: () => [["HGETALL", `sess:${session(1)}`]], update: () => [["HSET", `sess:${session(1)}`, "page", "/cart"], ["EXPIRE", `sess:${session(1)}`, "1800"]], breaks: "To find all sessions of one user, you need a second key, for example a set for each user. Your program has to keep it up to date." },
      { id: "string", name: "One string of JSON for each session", load: (n) => range(n, (i) => ["SET", `sess:${session(i)}`, JSON.stringify({ user: i, role: "member", page: "/home" }), "EX", "1800"]), read: () => [["GET", `sess:${session(1)}`]], update: () => [["GET", `sess:${session(1)}`], ["SET", `sess:${session(1)}`, JSON.stringify({ user: 1, role: "member", page: "/cart" }), "EX", "1800"]], gap: "Read, change and write are three steps. Two requests of the same user can delete each other's change.", breaks: "Every change writes the whole session again. For small sessions that is fine." },
      { id: "one", name: "One big hash for all", load: (n) => range(Math.ceil(n / 250), (k) => ["HSET", "sessions", ...range(Math.min(250, n - k * 250), (i) => [session(k * 250 + i), JSON.stringify({ user: k * 250 + i, role: "member", page: "/home" })]).flat()]), read: () => [["HGET", "sessions", session(1)]], update: () => [["HGET", "sessions", session(1)], ["HSET", "sessions", session(1), JSON.stringify({ user: 1, role: "member", page: "/cart" })]], gap: "Here too, two requests can delete each other's change.", breaks: "EXPIRE works for the whole key. To end a single session after a time, you need HEXPIRE from Redis 7.4 or newer. And in a cluster, all sessions are on one server." },
    ],
  },
];

export interface Measured {
  memory: number;
  keys: number;
  encoding: string;
  read: Exchange;
  update: Exchange;
}
export interface Exchange {
  commands: number;
  bytesOut: number;
  bytesIn: number;
  shown: { line: string; reply: string }[];
}
const line = (argv: string[]) => argv.map((a) => (/^[\x21-\x7e]+$/.test(a) && !/["']/.test(a) ? a : `'${a}'`)).join(" ");

function talk(r: MiniRedis, cmds: string[][]): Exchange {
  const replies: Reply[] = cmds.map((c) => r.call(c).reply);
  return {
    commands: cmds.length,
    bytesOut: cmds.reduce((n, c) => n + encodeCommand(c).length, 0),
    bytesIn: replies.reduce((n, x) => n + encodeReply(x).length, 0),
    shown: cmds.map((c, i) => ({ line: line(c), reply: formatReply(replies[i]) })),
  };
}
/** Fills an empty server with one model and weighs it, then runs the read and the update. */
export function measure(m: Model, n: number): Measured {
  const r = new MiniRedis({ now: () => 1_760_000_000_000 });
  for (const c of m.load(n)) {
    const res = r.call(c);
    if (res.reply.t === "error") throw new Error(`${c[0]}: ${res.reply.v}`);
  }
  const memory = r.usedMemory();
  const keys = r.db.size;
  const first = [...r.db.values()][0];
  return { memory, keys, encoding: `${first.value.type} (${r.encodingOf(first)})`, read: talk(r, m.read(n)), update: talk(r, m.update(n)) };
}
