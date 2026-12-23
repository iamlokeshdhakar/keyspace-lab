"use client";
import { useState } from "react";
import { Btn, LabFrame, Notes, Range, Seg, Stats } from "@/components/ui";
import { ValueView } from "@/components/views";
import { templateBytes } from "@/engine/compact";
import { MiniRedis } from "@/engine/redis";

const SHAPES = {
  long: ["first_name", "last_name", "email_address", "country_code", "subscription_plan", "last_login_at"],
  short: ["fn", "ln", "em", "cc", "pl", "at"],
} as const;
const COUNTRIES = ["IT", "NO", "IN", "BR", "JP"];
const row = (i: number) => [`name${i}`, `family${i}`, `u${i}@example.com`, COUNTRIES[i % 5], i % 3 ? "free" : "pro", String(1760000000 + i * 977)];
type Extra = "none" | "one" | "all" | "big" | "ttl";
const EXTRAS: Record<Exclude<Extra, "none">, [string, string]> = {
  one: ["One more field for user:0", "user:0 now has a seventh field. So its list of names is different, and it needs a list of its own. Only one user uses that list."],
  all: ["One more field for all users", "All users got the same new field. So all of them moved to one new list, and Redis deleted the old one."],
  big: ["A value of 65 letters for user:0", "The value is too long for a small block. So user:0 has the form template-array now. It still shares the names with the others."],
  ttl: ["A TTL for one field of user:0", "Compact hashes have no place for the end time of a field. So user:0 got its own copy of the names again. Its form is listpackex."],
};

function build(keys: number, fields: readonly string[], extra: Extra, compact: boolean): MiniRedis {
  const r = new MiniRedis({ now: () => 0, config: compact ? { "hash-min-template-entries": "2" } : {} });
  for (let i = 0; i < keys; i++) r.call(["HSET", `user:${i}`, ...row(i).flatMap((v, k) => [fields[k], v])]);
  if (extra === "one") r.call(["HSET", "user:0", "beta", "1"]);
  if (extra === "all") for (let i = 0; i < keys; i++) r.call(["HSET", `user:${i}`, "beta", "1"]);
  if (extra === "big") r.call(["HSET", "user:0", fields[0], "x".repeat(65)]);
  if (extra === "ttl") r.call(["HEXPIRE", "user:0", "60", "FIELDS", "1", fields[5]]);
  return r;
}
const total = (r: MiniRedis) => [...r.db.values()].reduce((n, kv) => n + r.keyMemory(kv), 0);

/** The same users stored twice: once with the field names in every key, once with shared names. */
export function TemplateLab() {
  const [keys, setKeys] = useState(3);
  const [shape, setShape] = useState<"long" | "short">("long");
  const [extra, setExtra] = useState<Extra>("none");
  const [view, setView] = useState("0");
  const plain = build(keys, SHAPES[shape], extra, false);
  const compact = build(keys, SHAPES[shape], extra, true);
  const a = total(plain);
  const b = total(compact);
  const templates = compact.templates();
  const kv = compact.db.get(`user:${view}`) ?? compact.db.get("user:0");
  const old = kv && plain.db.get(kv.key);
  const change = Math.abs(Math.round((1 - b / a) * 100));
  return (
    <LabFrame id="hash" title="Field names stored once" onReset={() => (setKeys(3), setShape("long"), setExtra("none"), setView("0"))}>
      <Range label="Users with the same fields" value={keys} min={1} max={200} onChange={setKeys} />
      <Seg label="Field names" value={shape} onChange={setShape} options={[["long", "Long names"], ["short", "Names of two letters"]]} />
      <div className="row">
        {(Object.keys(EXTRAS) as (keyof typeof EXTRAS)[]).map((k) => (
          <Btn key={k} aria-pressed={extra === k} onClick={() => setExtra(extra === k ? "none" : k)}>
            {EXTRAS[k][0]}
          </Btn>
        ))}
      </div>
      <p style={{ margin: 0 }} aria-live="polite">
        {extra === "none" ? `${keys === 1 ? "One user has a list of names for itself" : `${keys} users share one list of names`}. ${b > a ? "This needs more memory than normal hashes." : b === a ? "This needs as much memory as normal hashes." : "Each key holds only its values."}` : EXTRAS[extra][1]}
      </p>
      <Stats
        items={[
          ["Normal hash, bytes for each user", Math.round(a / keys)],
          ["Compact hash, bytes for each user (about)", Math.round(b / keys), b < a ? "good" : "bad"],
          [b <= a ? "Memory saved" : "More memory needed", `${change}%`],
          ["Lists of names (templates)", templates.length],
        ]}
      />
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Template</th>
              <th>Field names</th>
              <th>Users</th>
              <th>Size</th>
            </tr>
          </thead>
          <tbody>
            {templates.map(({ tmpl, keys: n }) => (
              <tr key={tmpl.id}>
                <td>{tmpl.id}</td>
                <td className="mono small">{tmpl.fields.join(", ")}</td>
                <td>{n}</td>
                <td>{templateBytes(tmpl)} bytes</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {keys > 1 && <Seg label="Key to look at" value={view} onChange={setView} options={[["0", "user:0"], ["1", "user:1"]]} />}
      {kv && old && (
        <>
          <div className="panel">
            <h4>
              {kv.key} as a compact hash: {kv.value.enc}, about {compact.keyMemory(kv)} bytes
            </h4>
            <ValueView kv={kv} />
          </div>
          <div className="panel">
            <h4>
              {kv.key} as a normal hash: {old.value.enc}, {plain.keyMemory(old)} bytes
            </h4>
            <ValueView kv={old} />
          </div>
        </>
      )}
      <Notes items={extra === "none" ? [] : compact.notes} empty="All users have the same field names." />
    </LabFrame>
  );
}
