"use client";
import { useState } from "react";
import { Field, LabFrame, Seg, Stats } from "@/components/ui";
import { DictTables, show } from "@/components/views";
import { Dict } from "@/engine/dict";
import { hash32, toBytes } from "@/engine/util";

const f = (n: number) => n.toLocaleString("en");
const FIRST = ["name", "city", "email", "age", "shop", "lang", "phone", "plan"];
const NAMES = [...FIRST, ...Array.from({ length: 56 }, (_, i) => `field${i + 9}`)];

/** A table of a size that the reader chooses. A real one would grow by itself. */
export function tableOf(fields: number, buckets: number): Dict<string> {
  const d = new Dict<string>(buckets);
  for (const n of NAMES.slice(0, fields)) d.ht[0][hash32(n) & (buckets - 1)].push({ key: n, val: "" });
  d.used[0] = fields;
  return d;
}

export function BucketLab() {
  const [fields, setFields] = useState<"8" | "64">("8");
  const [buckets, setBuckets] = useState<"8" | "16" | "64">("8");
  const [name, setName] = useState("city");
  const d = tableOf(Number(fields), Number(buckets));
  const size = Number(buckets);
  const key = toBytes(name);
  const hash = hash32(key);
  const rest = hash % size;
  const chain = d.ht[0][rest];
  const at = chain.findIndex((e) => e.key === key);
  const compared = at === -1 ? chain.length : at + 1;
  const load = Number(fields) / size;
  const longest = Math.max(...d.ht[0].map((b) => b.length));
  return (
    <LabFrame id="bucket" onReset={() => (setFields("8"), setBuckets("8"), setName("city"))}>
      <div className="row end">
        <Field label="Field to find" size="w-m" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <div className="presets" role="group" aria-label="Example fields">
          {["city", "shop", "sofa"].map((n) => (
            <button key={n} type="button" aria-pressed={name === n} onClick={() => setName(n)}>
              {n}
            </button>
          ))}
        </div>
      </div>
      <Seg label="Fields in the hash" value={fields} onChange={setFields} options={[["8", "8 fields"], ["64", "64 fields"]]} />
      <Seg label="Size of the table" value={buckets} onChange={setBuckets} options={[["8", "8 buckets"], ["16", "16 buckets"], ["64", "64 buckets"]]} />
      <ol className="divide" aria-live="polite">
        <li>
          <span>The hash function turns {name ? show(key, 20) : "an empty name"} into a number</span>
          <b>{f(hash)}</b>
        </li>
        <li>
          <span>
            {f(hash)} ÷ {size} = {f(Math.floor(hash / size))}, and the rest is
          </span>
          <b>{rest}</b>
        </li>
        <li>
          <span>
            {chain.length === 0
              ? `Bucket ${rest} is empty, so there is no field with this name. Names compared`
              : at === -1
                ? `Redis compares every name in bucket ${rest}. None is the same, so the field isn't there. Names compared`
                : `Redis goes to bucket ${rest} and compares the names there until one is the same. Names compared`}
          </span>
          <b>{compared}</b>
        </li>
      </ol>
      <Stats
        items={[
          ["Load factor (fields for each bucket)", load.toLocaleString("en")],
          ["Longest chain", longest, longest > 5 ? "bad" : undefined],
          ["Names to compare in one block (listpack)", at === -1 ? Number(fields) : NAMES.indexOf(key) + 1],
        ]}
      />
      <DictTables dict={d} hit={at === -1 ? undefined : key} label={(e) => show(e.key, 14)} />
    </LabFrame>
  );
}
