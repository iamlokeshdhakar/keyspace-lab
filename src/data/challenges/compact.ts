import { subTtls, type MiniRedis } from "@/engine/redis";
import { ran, type Challenge } from "./kit";

const hash = (r: MiniRedis, k: string) => {
  const v = r.lookup(k, "peek")?.value;
  return v?.type === "hash" ? v : undefined;
};
const field = (r: MiniRedis, k: string, f: string) => {
  const v = hash(r, k);
  return v && r.hashGet(v, f);
};
const shares = (r: MiniRedis, k: string) => hash(r, k)?.enc === "template-listpack";
/** Milliseconds until a field or a member ends, or undefined if it has no time limit. */
const left = (r: MiniRedis, k: string, f: string) => {
  const v = r.lookup(k, "peek")?.value;
  const t = v && subTtls(v)?.get(f);
  return t === undefined ? undefined : t - r.now();
};

export const COMPACT: Challenge[] = [
  {
    id: "hash-shared-names",
    lesson: "hashes-compact",
    type: "terminal",
    title: "Make them share",
    prompt: "`sensor:1` and `sensor:2` are normal hashes, and their field names are almost the same. Turn on compact hashes for hashes with 3 or more fields. Then make both sensors use the same template. Both must keep `temp`, `room` and `unit`.",
    hint: "First CONFIG SET hash-min-template-entries 3. A hash changes only with the next write, so save one field of each sensor again. sensor:2 has a field that sensor:1 doesn't have. Delete it with HDEL.",
    setup: ["HSET sensor:1 temp 21 room hall unit C", "HSET sensor:2 unit C temp 19 room attic note old"],
    goals: [
      { label: "Compact hashes are on from 3 fields", ok: (r) => r.config["hash-min-template-entries"] === "3" },
      { label: "Both sensors have the form template-listpack", ok: (r) => shares(r, "sensor:1") && shares(r, "sensor:2") },
      { label: "They share one template", ok: (r) => r.templates().length === 1 && r.templates()[0].keys === 2 },
      { label: "Both still have temp, room and unit", ok: (r) => ["sensor:1", "sensor:2"].every((k) => ["temp", "room", "unit"].every((f) => field(r, k, f) !== undefined)) },
    ],
    solution: ["CONFIG SET hash-min-template-entries 3", "HDEL sensor:2 note", "HSET sensor:1 temp 21", "HSET sensor:2 temp 19"],
  },
  {
    id: "hash-field-otp",
    lesson: "hashes-field-ttl",
    type: "terminal",
    title: "A new code with a time limit",
    prompt: "Ana asked for a new login code. Change the field `code` in `login:7` to `9999`. The new code must stop working after 300 seconds. The field `user` and the key itself must have no time limit.",
    hint: "HSET removes the time limit of a field. Which command from the lesson gives it a new one?",
    setup: ["HSET login:7 user ana code 4821", "HEXPIRE login:7 300 FIELDS 1 code"],
    goals: [
      { label: "code is 9999", ok: (r) => field(r, "login:7", "code") === "9999" },
      { label: "code ends within 300 seconds", ok: (r) => { const t = left(r, "login:7", "code"); return t !== undefined && t > 0 && t <= 300_000; } },
      { label: "user is still there and has no time limit", ok: (r) => field(r, "login:7", "user") === "ana" && left(r, "login:7", "user") === undefined },
      { label: "The key has no time limit", ok: (r) => r.db.get("login:7")?.expireAt === null },
    ],
    solution: ["HSET login:7 code 9999", "HEXPIRE login:7 300 FIELDS 1 code"],
  },
  {
    id: "set-online-now",
    lesson: "sets-member-ttl",
    type: "terminal",
    title: "Two signs of life",
    prompt: "`ana` is in the set `online`, and she has 20 seconds left. Now a sign of life arrives from `ana` and from `ben`. Give both 60 seconds with **one** command. `ben` must never be in the set without a time limit.",
    hint: "SADD can't set a time, and SEXPIRE can't add a member. Use the command that does both, with MEMBERS 2.",
    setup: ["SADDEX online EX 20 MEMBERS 1 ana"],
    goals: [
      { label: "ana has between 50 and 60 seconds", ok: (r) => { const t = left(r, "online", "ana"); return t !== undefined && t > 50_000 && t <= 60_000; } },
      { label: "ben has between 50 and 60 seconds", ok: (r) => { const t = left(r, "online", "ben"); return t !== undefined && t > 50_000 && t <= 60_000; } },
      { label: "One SADDEX named both", ok: (_, h) => ran(h, /^saddex\s+online\s(?=.*\bana\b)(?=.*\bben\b)/i) },
      { label: "ben was never added with SADD", ok: (_, h) => !ran(h, /^sadd\s+online\s.*\bben\b/i) },
    ],
    solution: ["SADDEX online EX 60 MEMBERS 2 ana ben"],
  },
];
