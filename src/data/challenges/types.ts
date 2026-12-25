import type { MiniRedis } from "@/engine/redis";
import { estimate, registers } from "@/engine/ext/hll";
import { readField } from "@/engine/ext/bits";
import { bytesOf } from "@/engine/ext/kit";
import { idText } from "@/engine/ext/stream-model";
import { ran, str, zitems, type Challenge } from "./kit";

const range = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));
/** Numbers of the bits that are 1. */
const ones = (r: MiniRedis, k: string) => [...bytesOf(str(r, k) ?? "")].flatMap((b, i) => range(8, (j) => (b & (128 >> j) ? i * 8 + j : -1))).filter((x) => x >= 0);
const stream = (r: MiniRedis, k: string) => {
  const v = r.lookup(k, "peek")?.value;
  return v?.type === "stream" ? v : null;
};
/** What PFCOUNT would say for these keys, without touching the server. */
const distinct = (r: MiniRedis, keys: string[]) => {
  const max = new Uint8Array(16384);
  for (const k of keys) registers(bytesOf(str(r, k) ?? ""))?.forEach((v, i) => v > max[i] && (max[i] = v));
  return estimate(max);
};
const bits = (k: string, xs: number[]) => xs.map((x) => `SETBIT ${k} ${x} 1`);
const users = (from: number, n: number) => range(n, (i) => `u${from + i}`).join(" ");

export const TYPES: Challenge[] = [
  {
    id: "pick-a-type",
    lesson: "choosing-a-type",
    type: "choice",
    title: "Which type fits?",
    prompt: "Choose the type that answers each question with one command.",
    hint: "Ask three things. Does the order matter? Is each thing in it only once? Must the number be exact?",
    items: [
      { text: "Show the 20 newest messages of a user", options: ["List", "Set", "Hash"], answer: "List", why: "A list keeps the order in which things arrive. LPUSH adds at the beginning, and LRANGE reads the first 20." },
      { text: "Which two articles have the same tags?", options: ["List", "Set", "String"], answer: "Set", why: "Each tag is in the set only once, and SINTER finds what two sets share." },
      { text: "Which reminders must be sent in the next minute?", options: ["Hash", "Set", "Sorted set"], answer: "Sorted set", why: "The time is the score. So Redis can read everything up to a certain time." },
      { text: "Three programs must all read every payment, also after a restart", options: ["List", "Stream", "Set"], answer: "Stream", why: "Reading a stream removes nothing. Each program remembers how far it has come." },
      { text: "About how many different people visited the site today? There were millions", options: ["Set", "HyperLogLog", "Sorted set"], answer: "HyperLogLog", why: "\"About\" is good enough here, and it needs only 12 KB." },
    ],
  },
  {
    id: "bitmap-days",
    lesson: "bitmaps",
    type: "terminal",
    title: "Loyal and lost users",
    prompt: "The bitmaps `mon`, `tue` and `wed` have one bit for each user. Save two results: `loyal` with the users who came on all three days, and `lost` with those who came on Monday and on no other day.",
    hint: "Use BITOP twice. After BITOP comes the word, then the new key, then the three days. Look at the table in the lesson for the two words.",
    setup: [...bits("mon", [1, 4, 6, 9, 17]), ...bits("tue", [1, 2, 6, 17, 30]), ...bits("wed", [1, 9, 17, 22])],
    goals: [
      { label: "loyal has the users 1 and 17", ok: (r) => ones(r, "loyal").join() === "1,17" },
      { label: "lost has only user 4", ok: (r) => ones(r, "lost").join() === "4" },
      { label: "You made both with BITOP", ok: (_, h) => ran(h, /^bitop\s+\w+\s+"?loyal/i) && ran(h, /^bitop\s+\w+\s+"?lost/i) },
    ],
    solution: ["BITOP AND loyal mon tue wed", "BITOP DIFF lost mon tue wed"],
  },
  {
    id: "bitfield-coins",
    lesson: "bitfields",
    type: "terminal",
    title: "Coins that never fall back",
    prompt: "The key `player:3` has two `u8` counters: box 0 holds 9 lives, and box 1 holds 240 coins. The player finds 50 coins. Add them, but the counter must stop at 255. Then read both boxes with one command.",
    hint: "Put OVERFLOW and the right word before INCRBY. The coins are in box #1. To read, write GET twice in one BITFIELD.",
    setup: ["BITFIELD player:3 SET u8 #0 9 SET u8 #1 240"],
    goals: [
      { label: "Box 1 holds 255 coins", ok: (r) => Number(readField(str(r, "player:3") ?? "", 8, 8, false)) === 255 },
      { label: "Box 0 still holds 9 lives", ok: (r) => Number(readField(str(r, "player:3") ?? "", 0, 8, false)) === 9 },
      { label: "You added the coins with INCRBY", ok: (_, h) => ran(h, /^bitfield\s+"?player:3"?\s.*incrby\s+u8\s+"?(#1|8)"?\s+50/i) },
      { label: "You read both boxes with one command", ok: (_, h) => ran(h, /^bitfield(_ro)?\s+"?player:3"?\s+get\s+u8\s+\S+\s+get\s+u8\s+\S+\s*$/i) },
    ],
    solution: ["BITFIELD player:3 OVERFLOW SAT INCRBY u8 #1 50", "BITFIELD player:3 GET u8 #0 GET u8 #1"],
  },
  {
    id: "hll-days",
    lesson: "hyperloglog",
    type: "terminal",
    title: "Visitors of two days",
    prompt: "`mon` and `tue` count the visitors of two days. Some visitors came on both. Save a counter for both days together in `days`, and then ask how many different visitors there were. Don't change `mon` and `tue`.",
    hint: "PFMERGE takes the new key first, and then the two counters. After that, use PFCOUNT on the new key.",
    setup: [`PFADD mon ${users(0, 300)}`, `PFADD tue ${users(200, 300)}`],
    goals: [
      { label: "days counts both days together", ok: (r) => !!str(r, "days")?.startsWith("HYLL") && distinct(r, ["days"]) === distinct(r, ["mon", "tue"]) },
      { label: "You asked for the number of days", ok: (_, h) => ran(h, /^pfcount\s+"?days"?\s*$/i) },
      { label: "mon and tue are still the same", ok: (r) => distinct(r, ["mon"]) < 350 && distinct(r, ["tue"]) < 350 && distinct(r, ["mon"]) > 250 },
    ],
    solution: ["PFMERGE days mon tue", "PFCOUNT days"],
  },
  {
    id: "geo-nearest",
    lesson: "geo",
    type: "terminal",
    title: "The three nearest stations",
    prompt: "`stations` has seven stations. Find the three nearest to the station `central`, at most 3 km away, the nearest first. `central` itself may be one of the three. The station `airport` is closed, so remove it from the key.",
    hint: "Start from a station with FROMMEMBER. Then come BYRADIUS, ASC and COUNT. To remove a station, remember what kind of key this really is.",
    setup: ["GEOADD stations 2.3522 48.8566 central 2.3700 48.8600 harbour 2.3400 48.8500 museum 2.3530 48.8790 north 2.3000 48.8500 stadium 2.4100 48.8300 airport 2.3560 48.8440 garden"],
    goals: [
      { label: "You searched around central, within 3 km", ok: (_, h) => ran(h, /^geosearch\s+"?stations"?\s(?=.*\bfrommember\s+"?central\b)(?=.*\bbyradius\s+(3\s+km|3000\s+m)\b)/i) },
      { label: "The answer has three stations, the nearest first", ok: (_, h) => ran(h, /^geosearch\s+"?stations"?\s(?=.*\bfrommember\s+"?central\b)(?=.*\basc\b)(?=.*\bcount\s+3\b)/i) },
      { label: "airport is not in the key any more, and the other six are", ok: (r) => { const s = zitems(r, "stations").map((x) => x.ele); return s.length === 6 && !s.includes("airport"); } },
    ],
    solution: ["GEOSEARCH stations FROMMEMBER central BYRADIUS 3 km ASC COUNT 3 WITHDIST", "ZREM stations airport"],
  },
  {
    id: "stream-new",
    lesson: "streams-basics",
    type: "terminal",
    title: "Read only the new orders",
    prompt: "The stream `orders` has four entries. Your program has read everything up to the ID `2-0`. Read only what came after it, with `XREAD`. Then add a new order with the ID `5-0` and the fields `item lamp` and `price 20`.",
    hint: "After XREAD comes the word STREAMS, then the key, then the last ID that you know. In XADD, write the ID after the key, and then the fields and values.",
    setup: ["XADD orders 1-0 item pen price 2", "XADD orders 2-0 item book price 12", "XADD orders 3-0 item cup price 7", "XADD orders 4-0 item bag price 35"],
    goals: [
      { label: "You read only the entries after 2-0", ok: (_, h) => ran(h, /^xread\s+(count\s+\d+\s+)?streams\s+"?orders"?\s+2(-0)?\s*$/i) },
      { label: "The order 5-0 is there, with item lamp and price 20", ok: (r) => { const e = stream(r, "orders")?.nodes.flatMap((n) => n.entries.map((x) => ({ id: idText(x.id), f: x.pairs, d: x.deleted }))).find((x) => x.id === "5-0" && !x.d); return !!e && JSON.stringify(e.f).replace(/[[\]"]/g, "") === "item,lamp,price,20"; } },
    ],
    solution: ["XREAD STREAMS orders 2-0", "XADD orders 5-0 item lamp price 20"],
  },
  {
    id: "stream-trim",
    lesson: "streams-structure",
    type: "terminal",
    title: "Shorten it the cheap way",
    prompt: "On this server a block has room for only 4 entries. `readings` has 12 entries in 3 blocks. Shorten it so that at least the newest 6 stay. No deleted entry may be left in memory. Then add the entry `13-0` in such a way that Redis doesn't have to store its field names again.",
    hint: "An exact limit of 6 is in the middle of a block. Which sign lets Redis remove only whole blocks? For the new entry, first look at the fields of the others with XRANGE readings - + COUNT 1.",
    setup: ["CONFIG SET stream-node-max-entries 4", ...range(12, (i) => `XADD readings ${i + 1}-0 temp ${20 + (i % 5)} hum ${50 + i}`)],
    goals: [
      { label: "The entries 7-0 to 12-0 are there, and 1-0 to 4-0 are gone", ok: (r) => { const ids = stream(r, "readings")?.nodes.flatMap((n) => n.entries.filter((e) => !e.deleted).map((e) => idText(e.id))) ?? []; return range(6, (i) => `${i + 7}-0`).every((x) => ids.includes(x)) && range(4, (i) => `${i + 1}-0`).every((x) => !ids.includes(x)); } },
      { label: "No deleted entry is left in memory", ok: (r) => { const s = stream(r, "readings"); return !!s && s.length < 12 && s.nodes.every((n) => n.entries.every((e) => !e.deleted)); } },
      { label: "13-0 has the same fields in the same order: temp, hum", ok: (r) => { const s = stream(r, "readings"); const e = s?.nodes.flatMap((n) => n.entries).find((x) => idText(x.id) === "13-0"); return !!e && JSON.stringify(e.pairs).replace(/[[\]"]/g, "").replace(/,[\d.]+/g, "") === "temp,hum"; } },
    ],
    solution: ["XTRIM readings MAXLEN ~ 6", "XADD readings 13-0 temp 21 hum 60"],
  },
  {
    id: "design-watching",
    lesson: "design-method",
    type: "terminal",
    title: "Build the number of viewers",
    prompt: "These people watch lesson 7, with the second of each message: ana at 1000, bo at 1030, chen at 1055, and ana again at 1058. Now it is second 1100, and somebody counts for 60 seconds. Save the messages in `watching:7`. Remove everybody who is too old. Make sure that the key ends by itself when nobody watches any more. At the end, ask for the number.",
    hint: "In ZADD, the score is the time and the member is the person. Which times are too old, if now is 1100?",
    setup: [],
    goals: [
      { label: "In watching:7 there are chen with 1055 and ana with 1058", ok: (r) => zitems(r, "watching:7").map((x) => `${x.ele}@${x.score}`).join() === "chen@1055,ana@1058" },
      { label: "The old ones were removed by their time", ok: (_, h) => ran(h, /^zremrangebyscore\s+"?watching:7"?\s/i) },
      { label: "The key has a time to live", ok: (r) => (r.lookup("watching:7", "peek")?.expireAt ?? 0) > r.now() },
      { label: "You asked for the number with one command", ok: (_, h) => ran(h, /^(zcard|zcount)\s+"?watching:7/i) },
    ],
    solution: ["ZADD watching:7 1000 ana", "ZADD watching:7 1030 bo", "ZADD watching:7 1055 chen", "ZADD watching:7 1058 ana", "ZREMRANGEBYSCORE watching:7 -inf 1040", "EXPIRE watching:7 120", "ZCARD watching:7"],
  },
];
