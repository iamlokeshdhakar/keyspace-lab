"use client";
import { MemoryDefragLab, MemoryInfoLab } from "./storage";
import { useState } from "react";
import { Btn, Field, LabFrame, Notes, Pick, Range, Seg, Stats } from "@/components/ui";
import { DictTables, ListRow, Listpack, show, SkipLanes, StringBytes, ValueView } from "@/components/views";
import { setOp } from "@/engine/commands";
import { MiniRedis, type Value } from "@/engine/redis";
import { SkipList, type TraceHop } from "@/engine/skiplist";
import { hash32, parseDouble, toBytes } from "@/engine/util";
import { q, useRedis } from "@/lib/useRedis";
import { linkedMemory } from "@/sims/listwalk";
import { lpBytes, LP_HDR } from "@/engine/sizes";
import { ListEnds } from "./foundations/listends";
import { ZsetForms } from "./foundations/zforms";
import { SetMix } from "./foundations/setmix";
import { InnerTtlLab } from "./compact/inner-ttl";
import { TemplateLab } from "./compact/template";
import { useBench } from "./useBench";
import { Ran } from "./shared";
import { plural } from "@/lib/words";

/* ---------------------------------------------------------------- strings */

/** Says why a control is switched off, or what to type. */
const Why = ({ children }: { children: string }) => (
  <p className="small muted" style={{ margin: 0 }} aria-live="polite">
    {children}
  </p>
);
const bytesOf = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "byte" : "bytes"}`;

const STRING_START: Record<string, [string, string]> = { sds: ["name", "Ada"], encodings: ["n", "12345"], counters: ["hits", "41"] };
const STRING_TRY: Record<string, [string, string][]> = {
  sds: [["Ada", "Ada"], ["50 letters", "x".repeat(50)], ["300 letters", "y".repeat(300)], ["An emoji", "👋"]],
  encodings: [["A number", "12345"], ["A short text", "hello"], ["40 letters", "x".repeat(40)], ["41 letters", "x".repeat(41)], ["A number with a zero in front", "007"]],
  counters: [["The largest whole number", "9223372036854775807"], ["A word", "ten"], ["A number with a zero in front", "007"], ["A decimal number", "3.0"]],
};
interface Past {
  line: string;
  enc: string;
  len: number;
  /** How many bytes of text fit without a new block. The same as len when nothing fits. */
  room: number;
  bytes: number;
  moved: boolean;
}
/** The size of a string after one command, and whether its bytes had to go to another block. */
function snapshot(redis: MiniRedis, key: string, line: string, before?: Past): Past | null {
  const kv = redis.lookup(toBytes(key), "peek");
  const v = kv?.value.type === "string" ? kv.value : null;
  if (!kv || !v) return null;
  const room = v.sds && v.sds.type !== 5 ? v.sds.alloc : v.s.length;
  const bytes = redis.keyMemory(kv);
  return { line, enc: v.enc, len: v.s.length, room, bytes, moved: !!before && (before.enc !== v.enc || before.bytes !== bytes) };
}
/** Length and room after each command, so that the jumps of the room can be seen. */
function Growth({ past }: { past: Past[] }) {
  const max = Math.max(...past.map((p) => p.room), 1);
  return (
    <div className="panel">
      <h4>How the string has changed, newest first</h4>
      <p className="small muted" style={{ margin: "0 0 10px" }}>
        The filled part of a bar is the text. The empty part is free room. The longest bar has {bytesOf(max)}.
      </p>
      <ol className="growth">
        {past
          .map((p, i) => (
            <li key={i}>
              <span className="mono">{p.line}</span>
              <span className="t" aria-hidden>
                <i style={{ width: `${(p.len / max) * 100}%` }} />
                <i className="spare" style={{ width: `${((p.room - p.len) / max) * 100}%` }} />
              </span>
              <span>
                {p.enc}, length {p.len.toLocaleString("en")}, room {p.enc === "int" ? "not needed" : p.room.toLocaleString("en")} {p.moved && <span className="tag hot">new block</span>}
              </span>
            </li>
          ))
          .reverse()}
      </ol>
    </div>
  );
}
export function StringLab({ variant = "sds" }: { variant?: string }) {
  const [k0, v0] = STRING_START[variant] ?? STRING_START.sds;
  const h = useRedis([`SET ${k0} ${v0}`]);
  const [key, setKey] = useState(k0);
  const [val, setVal] = useState(v0);
  const [add, setAdd] = useState(" Lovelace");
  const [cur, setCur] = useState(k0);
  const [first] = useState(() => snapshot(h.redis, k0, `SET ${k0} ${v0}`)!);
  const [past, setPast] = useState<Past[]>([first]);
  /** Runs commands on one key and writes down what became of it. */
  const go = (k: string, ...lines: string[]) => {
    const seen = k === cur ? [...past] : [];
    for (const line of lines) {
      const r = h.run(line);
      if (r.reply.t === "error") continue;
      const now = snapshot(h.redis, k, show(r.argv.join(" "), 26), seen.at(-1));
      if (now) seen.push(now);
      else seen.length = 0;
    }
    setPast(seen.slice(-60));
  };
  const kv = h.redis.lookup(toBytes(cur), "peek");
  const v = kv?.value.type === "string" ? kv.value : null;
  const parts = kv ? h.redis.memoryParts(kv) : [];
  const total = parts.reduce((n, p) => n + p.allocated, 0);
  const set = (k = key, x = val) => {
    if (cur !== k) h.run(`DEL ${q(cur)}`);
    go(k, `SET ${q(k)} ${q(x)}`);
    setCur(k);
  };
  const numeric = variant === "counters";
  return (
    <LabFrame id="string" onReset={() => (h.reset(), setKey(k0), setVal(v0), setAdd(" Lovelace"), setCur(k0), setPast([first]))}>
      <form className="row end" onSubmit={(e) => (e.preventDefault(), key && set())}>
        <Field label="Key name" size="w-m" value={key} maxLength={300} onChange={(e) => setKey(e.target.value)} />
        <Field label="Value" value={val} maxLength={5000} onChange={(e) => setVal(e.target.value)} />
        <Btn kind="primary" type="submit" disabled={!key}>
          Save (SET)
        </Btn>
      </form>
      {!key && <Why>Type a name for the key first, for example user:1.</Why>}
      <div className="presets" role="group" aria-label="Save an example value">
        {(STRING_TRY[variant] ?? STRING_TRY.sds).map(([label, x]) => (
          <button key={label} type="button" onClick={() => (setVal(x), setKey(key || k0), set(key || k0, x))}>
            {label}
          </button>
        ))}
      </div>
      {numeric ? (
        <div className="row">
          <Btn onClick={() => go(cur, `INCR ${q(cur)}`)}>Add 1 (INCR)</Btn>
          <Btn onClick={() => go(cur, `DECR ${q(cur)}`)}>Subtract 1 (DECR)</Btn>
          <Btn onClick={() => go(cur, `INCRBY ${q(cur)} 10`)}>Add 10 (INCRBY)</Btn>
          <Btn onClick={() => go(cur, `INCRBYFLOAT ${q(cur)} 0.1`)}>Add 0.1 (INCRBYFLOAT)</Btn>
          <Btn onClick={() => go(cur, `DEL ${q(cur)}`)}>Delete the key (DEL)</Btn>
        </div>
      ) : (
        <div className="row end">
          <Field label="Text to add" size="w-m" value={add} maxLength={2000} onChange={(e) => setAdd(e.target.value)} />
          <Btn onClick={() => go(cur, `APPEND ${q(cur)} ${q(add)}`)}>Add it at the end (APPEND)</Btn>
          {variant === "sds" && <Btn onClick={() => go(cur, ...Array.from({ length: 10 }, () => `APPEND ${q(cur)} x`))}>Add one letter, 10 times</Btn>}
          <Btn onClick={() => go(cur, `INCR ${q(cur)}`)}>Add 1 (INCR)</Btn>
        </div>
      )}
      <Ran last={h.last} />
      <Stats
        items={[
          ["Encoding (how it is stored)", v?.enc ?? "none"],
          ["Length of the value", bytesOf(v?.s.length ?? 0)],
          ["Room in the block (capacity)", v?.enc === "int" ? "not needed" : bytesOf(v?.sds && v.sds.type !== 5 ? v.sds.alloc : (v?.s.length ?? 0))],
          ["Free room for more text", bytesOf(v?.sds && v.sds.type !== 5 ? v.sds.alloc - v.sds.len : 0)],
          ["Blocks of memory", parts.length],
          ["Memory for this key", bytesOf(total)],
        ]}
      />
      {past.length > 0 && <Growth past={past} />}
      {kv ? <StringBytes kv={kv} /> : <p className="muted">The key doesn&apos;t exist now. Save a value to create it again.</p>}
      <Notes items={h.last?.notes ?? []} empty="The last command changed nothing in the way the value is stored." />
    </LabFrame>
  );
}

/* ------------------------------------------------------------------ lists */

const LIST_FULL = 390;
/** What a value of list-max-listpack-size means. */
const nodeRule = (x: string) => (Number(x) > 0 ? `${x} means: at most ${x} values in one node.` : `${x} means: at most ${x === "-1" ? 4 : 8} KB in one node, however many values that is.`);
export function ListLab({ variant = "listpack" }: { variant?: string }) {
  return variant === "ends" ? <ListEnds /> : <ListInside variant={variant} />;
}
function ListInside({ variant }: { variant: string }) {
  const quick = variant === "quicklist";
  const [limit, setLimit] = useState(quick ? "4" : "-2");
  const h = useRedis(quick ? ["RPUSH queue a b c"] : ["RPUSH queue 7"], { "list-max-listpack-size": quick ? "4" : "-2" });
  const [val, setVal] = useState(quick ? "job-1" : "300");
  const kv = h.redis.lookup("queue", "peek");
  const v = kv?.value.type === "list" ? kv.value : null;
  const items = v ? h.redis.listItems(v) : [];
  const full = items.length > LIST_FULL;
  // In a block, everything behind a change moves: at the front that is the rest of the first block, at the back only the end byte.
  const act = h.last?.reply.t === "error" ? undefined : h.last?.argv[0]?.toUpperCase();
  const first = v?.enc === "quicklist" ? (v.nodes[0] ?? []) : items;
  const moved = !v || !act ? 0 : act === "LPUSH" ? lpBytes(first.slice(1)) - LP_HDR : act === "LPOP" ? lpBytes(first) - LP_HDR : 1;
  const push = (cmd: string) => {
    h.run(`${cmd} queue ${q(val)}`);
    const m = /^(.*?)(\d+)$/.exec(val);
    if (m && m[1]) setVal(`${m[1]}${Number(m[2]) + 1}`);
  };
  return (
    <LabFrame id="list" onReset={h.reset}>
      <div className="row end">
        <Field label="Value" size="w-m" value={val} maxLength={9000} onChange={(e) => setVal(e.target.value)} />
        <Btn onClick={() => push("LPUSH")} disabled={full}>
          Add at the front (LPUSH)
        </Btn>
        <Btn kind="primary" onClick={() => push("RPUSH")} disabled={full}>
          Add at the back (RPUSH)
        </Btn>
      </div>
      <div className="row">
        <Btn onClick={() => h.run("LPOP queue")} disabled={!v}>
          Take from the front (LPOP)
        </Btn>
        <Btn onClick={() => h.run("RPOP queue")} disabled={!v}>
          Take from the back (RPOP)
        </Btn>
        <Btn onClick={() => h.run(`RPUSH queue ${Array.from({ length: 6 }, (_, i) => `m${i + 1}`).join(" ")}`)} disabled={full}>
          Add six values at once
        </Btn>
        <Btn onClick={() => h.run(`RPUSH queue ${"z".repeat(3000)}`)} disabled={full}>
          Add 3,000 letters
        </Btn>
      </div>
      {full && <Why>This lab stops at about 400 values. Take some out before you add more.</Why>}
      {!v && <Why>There is nothing to take out. Add a value first.</Why>}
      {quick && (
        <div className="row end">
          <Pick label="Limit of a node (list-max-listpack-size)" size="grow" value={limit} options={["2", "4", "8", "-1", "-2"]} onChange={(x) => (setLimit(x), h.run(`CONFIG SET list-max-listpack-size ${x}`))} />
          <p className="small muted" style={{ margin: 0, flex: "1 1 200px" }}>
            {nodeRule(limit)} {Number(limit) > 0 ? "" : limit === "-2" ? "This is the normal setting." : ""}
          </p>
        </div>
      )}
      <Ran last={h.last && h.last.argv.join(" ").length < 300 ? h.last : null} />
      <Stats
        items={[
          ["Encoding (how it is stored)", v?.enc ?? "none"],
          ["Values in the list", items.length],
          [quick ? "Nodes" : "Blocks for the values", v ? (v.enc === "listpack" ? 1 : v.nodes.length) : 0],
          ["Bytes moved by the last command", h.last ? bytesOf(moved) : "none yet"],
          ["Memory for the whole key", bytesOf(kv ? h.redis.keyMemory(kv) : 0)],
          ["The same values, each in a block of its own", bytesOf(linkedMemory(items.map((x) => x.length)))],
        ]}
      />
      {kv && <ListRow items={items} />}
      {kv ? <ValueView kv={kv} /> : <p className="muted">The list is empty, so Redis has deleted the key.</p>}
      {v?.enc === "listpack" && <Why>The whole key needs more than this block. The key&apos;s name and its header are stored in another one.</Why>}
      <Notes items={h.last?.notes ?? []} empty="The last command didn't change how the list is stored." />
    </LabFrame>
  );
}

/* ----------------------------------------------------------------- hashes */

const NAMES = ["name", "email", "city", "plan", "age", "lang", "theme", "score", "team", "role", "zone", "phone", "level", "badge", "color", "shift", "floor", "visits", "tier", "photo"];
const HASH_FULL = 64;
export function HashLab({ variant = "threshold" }: { variant?: string }) {
  if (variant === "compact") return <TemplateLab />;
  if (variant === "field-ttl") return <InnerTtlLab kind="hash" />;
  return <HashLayout variant={variant} />;
}
function HashLayout({ variant }: { variant: string }) {
  const rehash = variant === "rehash";
  const setup = rehash
    ? ["HSET user:1 warm 1", `HSET user:1 ${NAMES.slice(0, 7).map((n, i) => `${n} ${i}`).join(" ")}`]
    : ["HSET user:1 name Ada city Pune plan pro"];
  const h = useRedis(setup, { "hash-max-listpack-entries": rehash ? "1" : "8" });
  const [field, setField] = useState(rehash ? "score" : "age");
  const [val, setVal] = useState("36");
  const [found, setFound] = useState<{ key: string; text: string } | null>(null);
  const kv = h.redis.lookup("user:1", "peek");
  const v = kv?.value.type === "hash" ? kv.value : null;
  const pairs = v ? h.redis.hashPairs(v) : [];
  const moving = v?.enc === "hashtable" && v.dict.rehashing;
  const nextName = (used: string) => NAMES.find((n) => n !== used && !pairs.some(([f]) => f === n)) ?? `field${pairs.length + 2}`;
  const add = () => {
    h.run(`HSET user:1 ${q(field)} ${q(val)}`);
    setField(nextName(field));
    setFound(null);
  };
  const look = (f: string) => {
    let text = "Redis read the block from the start and compared the field names until one was the same.";
    if (v?.enc === "hashtable") {
      // Describe the tables as the lookup will find them, after the rehash step it performs first.
      const res = h.run(`HGET user:1 ${q(f)}`);
      const d = v.dict;
      const hash = hash32(toBytes(f));
      const b0 = d.ht[0].length ? hash & (d.ht[0].length - 1) : 0;
      const b1 = hash & (d.ht[1].length - 1);
      const inOld = d.ht[0][b0]?.some((e) => e.key === toBytes(f));
      text = !d.rehashing
        ? `There is only one table. Redis looked in bucket ${b0}.`
        : b0 < d.rehashidx
          ? `Bucket ${b0} of the old table has already moved. So Redis looked only in bucket ${b1} of the new table.`
          : inOld
            ? `Redis looked in the old table first, in bucket ${b0}, and found the field there.`
            : `The field is not in bucket ${b0} of the old table. So Redis also looked in bucket ${b1} of the new table.`;
      if (res.reply.t === "nil") text += " There is no field with this name.";
    } else {
      const res = h.run(`HGET user:1 ${q(f)}`);
      if (res.reply.t === "nil") text = v ? "Redis read the whole block and compared all field names. There is no field with this name." : "The key doesn't exist, so there is nothing to look for.";
    }
    setFound({ key: toBytes(f), text });
  };
  return (
    <LabFrame id="hash" onReset={h.reset}>
      <div className="row end">
        <Field label="Field" size="w-m" value={field} maxLength={200} onChange={(e) => setField(e.target.value)} />
        <Field label="Value" size="w-m" value={val} maxLength={2000} onChange={(e) => setVal(e.target.value)} />
        <Btn kind="primary" onClick={add} disabled={pairs.length >= HASH_FULL}>
          Save the field (HSET)
        </Btn>
        <Btn onClick={() => look(field)}>Read the field (HGET)</Btn>
      </div>
      {pairs.length >= HASH_FULL && <Why>This lab stops at 64 fields. Delete one before you add another.</Why>}
      <div className="row">
        {rehash ? (
          <>
            <Btn disabled={!pairs.length} onClick={() => look(show(pairs[0][0], 999))}>
              Read the first field
            </Btn>
            <Btn disabled={!pairs.length} onClick={() => look("missing")}>
              Read a field that isn&apos;t there
            </Btn>
          </>
        ) : (
          <Btn onClick={() => (h.run(`HSET user:1 bio ${"b".repeat(65)}`), setFound(null))}>Add a value of 65 letters</Btn>
        )}
        {!rehash && (
          <>
            <Btn onClick={() => (h.run(`HINCRBY user:1 ${q(field)} 1`), setFound(null))} disabled={pairs.length >= HASH_FULL}>
              Add 1 to the field (HINCRBY)
            </Btn>
            <Btn onClick={() => (h.run(`HDEL user:1 ${q(field)}`), setFound(null))}>Delete this field (HDEL)</Btn>
          </>
        )}
        <Btn disabled={!pairs.length} onClick={() => (h.run(`HDEL user:1 ${q(show(pairs[pairs.length - 1][0], 999))}`), setFound(null))}>
          Delete the last field (HDEL)
        </Btn>
      </div>
      <Ran last={h.last} />
      <Stats
        items={[
          ["Encoding (how it is stored)", v?.enc ?? "none"],
          ["Fields", pairs.length],
          rehash ? ["Move to another table", moving && v?.enc === "hashtable" ? `bucket ${v.dict.rehashidx} is next` : "not running"] : ["Limit of the small form", `${h.redis.config["hash-max-listpack-entries"]} fields`],
          ["Memory for the whole key", bytesOf(kv ? h.redis.keyMemory(kv) : 0)],
        ]}
      />
      {found && <Why>{found.text}</Why>}
      {!kv || !v ? (
        <p className="muted">The last field is deleted, so Redis has deleted the key too. Save a field to create it again.</p>
      ) : v.enc === "hashtable" ? (
        <DictTables dict={v.dict} hit={found?.key} label={(e) => `${show(e.key, 14)}: ${show(String(e.val), 10)}`} />
      ) : (
        <Listpack items={pairs.flat()} pairs names={["field name", "value"]} />
      )}
      <Notes items={h.last?.notes ?? []} empty="The last command didn't change how the hash is stored." />
    </LabFrame>
  );
}

/* ------------------------------------------------------------------- sets */

export function SetLab({ variant = "encodings" }: { variant?: string }) {
  if (variant === "combine") return <SetMix />;
  if (variant === "member-ttl") return <InnerTtlLab kind="set" />;
  return variant === "algebra" ? <SetAlgebra /> : <SetEncodings />;
}
const words = (s: string) => s.split(/[\s,]+/).filter(Boolean);
function SetEncodings() {
  const h = useRedis(["SADD ids 5"]);
  const [val, setVal] = useState("1");
  const kv = h.redis.lookup("ids", "peek");
  const v = kv?.value.type === "set" ? kv.value : null;
  const n = v ? h.redis.setSize(v) : 0;
  const typed = words(val).length > 0;
  const add = (x: string) => h.run(`SADD ids ${words(x).map(q).join(" ")}`);
  const last = h.last;
  return (
    <LabFrame id="set" onReset={h.reset}>
      <form className="row end" onSubmit={(e) => (e.preventDefault(), typed && add(val))}>
        <Field label="Members (put a space between two)" value={val} maxLength={600} onChange={(e) => setVal(e.target.value)} />
        <Btn kind="primary" type="submit" disabled={!typed}>
          Add (SADD)
        </Btn>
        <Btn disabled={!typed} onClick={() => h.run(`SREM ids ${words(val).map(q).join(" ")}`)}>
          Remove (SREM)
        </Btn>
      </form>
      {!typed && <Why>Type one or more members first, for example 12 40.</Why>}
      <div className="presets" role="group" aria-label="Add example members">
        {[["Add 1 and 9", "1 9"], ["Add 70000", "70000"], ["Add 5000000000", "5000000000"], ["Add the word apple", "apple"]].map(([label, p]) => (
          <button key={p} type="button" onClick={() => (setVal(p), add(p))}>
            {label}
          </button>
        ))}
        <button type="button" onClick={() => h.run(`SADD ids ${Array.from({ length: 130 }, (_, i) => `w${i}`).join(" ")}`)}>
          Add 130 words
        </button>
      </div>
      <div className="row">
        <Btn disabled={!kv} onClick={() => h.run("SUNIONSTORE ids ids")}>Build it again (SUNIONSTORE ids ids)</Btn>
      </div>
      <Ran last={last} line={last && last.argv.length > 12 ? `${last.argv.slice(0, 5).join(" ")} ... ${last.argv[last.argv.length - 1]}` : undefined} />
      <Stats
        items={[
          ["Encoding (how it is stored)", v?.enc ?? "none"],
          ["Members", n],
          ["Memory for the whole key", bytesOf(kv ? h.redis.keyMemory(kv) : 0)],
        ]}
      />
      {kv ? <ValueView kv={kv} /> : <p className="muted">The set is empty, so Redis has deleted the key. Add a member to create it again.</p>}
      {v?.enc === "intset" && <Why>The whole key needs more than these bytes. The key&apos;s name and its header are stored in another block.</Why>}
      <Notes items={last?.notes ?? []} empty="The last command didn't change how the set is stored." />
    </LabFrame>
  );
}
const seq = (from: number, n: number) => Array.from({ length: n }, (_, i) => `u${from + i}`).join(" ");
const SET_MAX = 200;
type Op = "inter" | "union" | "diff";
const OP_NAME: Record<Op, string> = { inter: "SINTER", union: "SUNION", diff: "SDIFF" };
function SetAlgebra() {
  const [typed, setTyped] = useState({ A: "u1 u2 u3", B: seq(3, 20), C: "" });
  const [op, setOpName] = useState<Op>("inter");
  const all = { A: [...new Set(words(typed.A))], B: [...new Set(words(typed.B))], C: [...new Set(words(typed.C))] };
  const names = (["A", "B", "C"] as const).filter((k) => k !== "C" || all.C.length);
  const redis = new MiniRedis({ now: () => 0 });
  const size = (k: "A" | "B" | "C") => Math.min(SET_MAX, all[k].length);
  for (const k of names) if (all[k].length) redis.exec(`SADD ${k} ${all[k].slice(0, SET_MAX).map(q).join(" ")}`);
  const res = setOp(redis, op, [...names]);
  const { probes, order, algorithm } = res.trace;
  const empty = names.filter((k) => !all[k].length);
  const others = names.length - 1;
  const small = Math.min(...names.map(size));
  const big = Math.max(...names.map(size));
  const checks = (n: number) => `${n} × ${others} = ${n * others}`;
  const explain =
    op === "inter"
      ? empty.length
        ? `Set ${empty[0]} is empty, so nothing can be in all sets. Redis answers at once and checks nothing.`
        : `Redis starts with the smallest set, ${order[0]}. It takes each member and checks whether the ${others === 1 ? "other set has" : "other sets have"} it too. That is at most ${checks(small)} checks. If Redis started with the biggest set, it could need ${checks(big)}.`
      : op === "union"
        ? "Redis adds every member of every set to a new set. There is no way to skip any of them."
        : !all.A.length
          ? "Set A is empty, so there is nothing to subtract from."
          : algorithm === 2
            ? "Redis chose way 2: it copies A into a new set, and then removes every member of the other sets from the copy."
            : `Redis chose way 1: it takes each member of A and checks whether ${others === 1 ? "the other set has" : "one of the other sets has"} it.`;
  return (
    <LabFrame id="set" onReset={() => (setTyped({ A: "u1 u2 u3", B: seq(3, 20), C: "" }), setOpName("inter"))}>
      <div className="row end">
        {(["A", "B", "C"] as const).map((k) => (
          <Field key={k} label={`Set ${k} (${all[k].length || (k === "C" ? "not used" : 0)}${all[k].length || k !== "C" ? (all[k].length === 1 ? " member" : " members") : ""})`} value={typed[k]} maxLength={3000} onChange={(e) => setTyped({ ...typed, [k]: e.target.value })} />
        ))}
      </div>
      {names.some((k) => all[k].length > SET_MAX) && <Why>This lab uses only the first 200 members of each set.</Why>}
      <div className="row">
        <Btn onClick={() => setTyped({ ...typed, A: typed.B, B: typed.A })}>Swap A and B</Btn>
        <Btn onClick={() => setTyped({ A: seq(1, 20), B: "u3 u4 u5", C: "u9 u10" })}>One big set and two small ones</Btn>
      </div>
      <Seg label="What to calculate" value={op} onChange={setOpName} options={[["inter", "In all sets (SINTER)"], ["union", "In any set (SUNION)"], ["diff", "Only in A (SDIFF)"]]} />
      <Stats
        items={[
          ["Members in the answer", res.members.length],
          [op === "union" || algorithm === 2 ? "Members added or removed" : "Checks made", probes],
          ["Order in which Redis reads the sets", probes ? order.join(", then ") : "none"],
        ]}
      />
      <p style={{ margin: 0 }}>{explain}</p>
      <div>
        <h4 style={{ fontSize: 15, marginBottom: 8 }}>
          Answer to {OP_NAME[op]} {names.join(" ")}
        </h4>
        <div className="chips">
          {res.members.slice(0, 80).map((m) => (
            <span key={m} className="chip">
              {show(m)}
            </span>
          ))}
          {res.members.length > 80 && <span className="muted small">and {res.members.length - 80} more</span>}
          {res.members.length === 0 && <span className="muted">No members.</span>}
        </div>
      </div>
    </LabFrame>
  );
}

/* ------------------------------------------------------------ sorted sets */

const PLAYERS: [number, string, number][] = [[120, "ana", 1], [150, "bo", 2], [180, "chen", 1], [210, "dev", 3], [260, "eli", 1], [300, "fay", 1], [340, "gus", 2], [410, "hana", 1]];
const EXTRA = ["ivy", "jo", "kai", "lena", "max", "nia", "otto", "pia", "quin", "rio", "sam", "tara", "uma", "vik"];
const MAX_MEMBERS = 22;
interface SkipState {
  zsl: SkipList;
  v: number;
  text: string;
  trace: TraceHop[];
  step: number;
  found: string | null;
  linear: number | null;
}
function bootSkip(): SkipState {
  const zsl = new SkipList(5);
  for (const [s, e, l] of PLAYERS) zsl.insert(s, e, l);
  return { zsl, v: 0, text: "Eight players of a game, sorted by score. Choose one and press Search.", trace: [], step: 0, found: null, linear: null };
}
export function SkipListLab({ variant = "" }: { variant?: string }) {
  if (variant === "dual") return <DualLab />;
  if (variant === "forms") return <ZsetForms />;
  return <Lanes variant={variant} />;
}
function Lanes({ variant }: { variant: string }) {
  const [s, setS] = useState(bootSkip);
  const [ele, setEle] = useState("ivy");
  const [score, setScore] = useState("275");
  const [level, setLevel] = useState("random");
  const nodes = s.zsl.toArray();
  const [target, setTarget] = useState("fay");
  const sel = nodes.find((n) => n.ele === target) ?? nodes[0];
  const upd = (p: Partial<SkipState>) => setS((x) => ({ ...x, v: x.v + 1, trace: [], step: 0, found: null, linear: null, ...p }));
  const free = EXTRA.find((n) => n !== ele && !nodes.some((x) => x.ele === n));
  const name = ele.trim();
  const sc = parseDouble(score.trim());
  const why = !name
    ? "Type a name for the new member, for example ivy."
    : sc === null || !Number.isFinite(sc)
      ? "Type a number for the score, for example 275."
      : nodes.some((n) => n.ele === name)
        ? `${name} is already in the list, and every member can be there only once. Type another name.`
        : nodes.length >= MAX_MEMBERS
          ? `The lab stops at ${MAX_MEMBERS} members, so that the picture stays readable. Remove one first.`
          : "";

  const insert = () => {
    if (why || sc === null) return;
    const trace: TraceHop[] = [];
    const n = s.zsl.insert(sc, name, level === "random" ? undefined : Number(level), trace);
    const h = n.level.length;
    upd({ text: `Added ${name} with ${plural(h, "level")}. ${h === 1 ? "About three of four new members get only level 1." : `By chance, about 1 of ${4 ** (h - 1)} new members gets level ${h} or higher.`}`, found: name });
    if (!free) return;
    setEle(free);
    setScore(String(100 + (hash32(free) % 380)));
  };
  const search = () => {
    if (!sel) return;
    const trace: TraceHop[] = [];
    const rank = s.zsl.rank(sel.score, sel.ele, trace);
    const compares = trace.filter((t) => t.to !== null).length;
    const spans = spanSum(s.zsl, trace);
    const left = s.zsl.length - rank;
    const sum = `The jumps on the path add up to ${spans.join(" + ")}${spans.length > 1 ? ` = ${rank}` : ""}, so ${sel.ele} is number ${rank}. ZRANK counts from 0, so its answer is ${rank - 1}.`;
    upd({ trace, step: trace.length, found: sel.ele, linear: rank, text: `Found ${sel.ele} after ${plural(compares, "comparison")}. ${sum}${variant === "ranks" ? ` Redis 8.6 to 8.10 counts from the other side and gets the same result: ${plural(left, "player")} after ${sel.ele}, so ${s.zsl.length} - ${left} = ${rank}.` : ""}` });
  };
  const change = (d: number) => {
    if (!sel) return;
    const how = s.zsl.updateScore(sel, sel.score + d);
    upd({ found: sel.ele, text: how === "in-place" ? `${sel.ele} now has ${plural(sel.score, "point")} and still stands between the same two neighbours. Redis only changed the number.` : `${sel.ele} now has ${plural(sel.score, "point")} and has passed a neighbour. Redis took it out of the list and put it back in at its new place, with the same number of levels.` });
  };
  const remove = () => {
    if (!sel || nodes.length < 2) return;
    s.zsl.delete(sel.score, sel.ele);
    upd({ text: `Removed ${sel.ele}. The arrows that pointed to it now point to the member after it.` });
  };
  const comparisons = s.trace.slice(0, s.step).filter((t) => t.to !== null).length;
  return (
    <LabFrame id="skiplist" onReset={() => setS(bootSkip())}>
      <div className="row end">
        <Pick label="Member to find or change" value={sel?.ele ?? ""} options={nodes.map((n) => n.ele)} onChange={setTarget} />
        <Btn kind="primary" onClick={search}>
          Search
        </Btn>
        {variant !== "ranks" && (
          <>
            <Btn onClick={() => change(5)}>Score +5</Btn>
            <Btn onClick={() => change(150)}>Score +150</Btn>
          </>
        )}
        <Btn onClick={remove} disabled={nodes.length < 2}>
          Remove
        </Btn>
      </div>
      <div className="row end">
        <Field label="New member" size="w-m" value={ele} maxLength={20} onChange={(e) => setEle(e.target.value)} />
        <Field label="Score" size="w-s" value={score} inputMode="decimal" onChange={(e) => setScore(e.target.value)} />
        <Pick label="Levels" size="w-s" value={level} options={["random", "1", "2", "3", "4", "5"]} onChange={setLevel} />
        <Btn onClick={insert} disabled={!!why}>
          Add
        </Btn>
      </div>
      {why && <Why>{why}</Why>}
      {nodes.length < 2 && <Why>The lab keeps at least one member. Add another one before you remove this one.</Why>}
      <SkipLanes zsl={s.zsl} trace={s.trace} upto={s.step} found={s.found ?? undefined} />
      {s.trace.length > 0 && (
        <div className="row">
          <Btn onClick={() => setS({ ...s, step: Math.max(0, s.step - 1) })} disabled={s.step === 0}>
            Step back
          </Btn>
          <Btn onClick={() => setS({ ...s, step: Math.min(s.trace.length, s.step + 1) })} disabled={s.step === s.trace.length}>
            Step forward
          </Btn>
          <span className="muted small">
            Step {s.step} of {s.trace.length}. {hopText(s.zsl, s.trace[s.step - 1])}
          </span>
        </div>
      )}
      <p style={{ margin: 0 }} aria-live="polite">
        {s.text}
      </p>
      {s.linear !== null && (
        <Stats
          items={[
            ["Comparisons so far", comparisons],
            ["Comparisons in a simple list with one level", s.linear],
            ["Members", nodes.length],
          ]}
        />
      )}
      {variant !== "ranks" && s.linear !== null && <p className="small muted" style={{ margin: 0 }}>Fewer comparisons are better. With so few members the levels save little or nothing. With a million members a simple list needs about 500,000 comparisons on average, and a skip list only about 40.</p>}
    </LabFrame>
  );
}
function nameOf(zsl: SkipList, id: number | null) {
  return id === null ? "the end" : id === 0 ? "the start" : (zsl.toArray().find((n) => n.id === id)?.ele ?? "?");
}
function hopText(zsl: SkipList, h?: TraceHop) {
  if (!h) return "The search begins at the start, on the highest level.";
  if (h.moved) return `Level ${h.level + 1}: go right, from ${nameOf(zsl, h.from)} to ${nameOf(zsl, h.to)}.`;
  const next = h.to === null ? "nothing comes next" : `${nameOf(zsl, h.to)} comes after the place we look for`;
  return `Level ${h.level + 1}: ${next}, so ${h.level ? "go one level down" : "stop here"}.`;
}
function spanSum(zsl: SkipList, trace: TraceHop[]): number[] {
  const byId = new Map([[0, zsl.header], ...zsl.toArray().map((n) => [n.id, n] as const)]);
  return trace.filter((t) => t.moved).map((t) => byId.get(t.from)?.level[t.level].span ?? 0);
}
interface DualRun {
  side: "dict" | "skip" | "both";
  text: string;
  trace: TraceHop[];
  found?: string;
}
/** The levels are random in Redis. Here they are the ones of the other skip list lab, so that the jumps have something to skip. */
function chosenLevels(r: MiniRedis) {
  const v = r.lookup("board", "peek")?.value;
  if (v?.type !== "zset" || v.enc !== "skiplist") return;
  v.zsl = new SkipList(5);
  for (const [s, e, l] of PLAYERS) v.dict.set(e, v.zsl.insert(s, e, l));
}
function DualLab() {
  const h = useBench([`ZADD board ${PLAYERS.map(([s, e]) => `${s} ${e}`).join(" ")}`], { config: { "zset-max-listpack-entries": "4" }, skiplist: true }, chosenLevels);
  const [who, setWho] = useState("dev");
  const [ran, setRan] = useState<DualRun | null>(null);
  const v = h.redis.lookup("board", "peek")?.value;
  if (v?.type !== "zset" || v.enc !== "skiplist") return null;
  const go = (cmd: string, run: DualRun) => {
    h.run(cmd);
    setRan(run);
  };
  const rankPath = () => {
    const trace: TraceHop[] = [];
    const node = v.zsl.toArray().find((n) => n.ele === who);
    if (node) v.zsl.rankFromTail(node, trace);
    return trace;
  };
  /** The first three members, reached along the lowest level. */
  const firstThree = () => v.zsl.toArray().slice(0, 3).map((n, i, all) => ({ from: i ? all[i - 1].id : 0, level: 0, to: n.id, moved: true }));
  const lit = (side: "dict" | "skip") => (ran && (ran.side === side || ran.side === "both") ? { borderColor: "var(--accent)", borderWidth: 2 } : undefined);
  const used = (side: "dict" | "skip") => (ran ? (ran.side === side || ran.side === "both" ? " (used)" : " (not used)") : "");
  return (
    <LabFrame id="skiplist" onReset={() => (h.reset(), setRan(null))}>
      <div className="row end">
        <Pick label="Player" value={who} options={v.zsl.toArray().map((n) => n.ele)} onChange={setWho} />
        <Btn kind="primary" onClick={() => go(`ZSCORE board ${who}`, { side: "dict", trace: [], found: who, text: "The hash table finds the player by name, and the score is stored right there. Redis did not search the skip list." })}>
          Read the score (ZSCORE)
        </Btn>
        <Btn kind="primary" onClick={() => go(`ZRANK board ${who}`, { side: "both", trace: rankPath(), found: who, text: "The hash table finds the player by name. From there Redis follows the skip list to the end and adds up the jumps. That says how many players come after this one, and so also the position." })}>
          Find the position (ZRANK)
        </Btn>
        <Btn onClick={() => go("ZRANGE board 0 2 WITHSCORES", { side: "skip", trace: firstThree(), text: "The skip list is already sorted. Redis goes to the first position and reads three neighbours." })}>First three players (ZRANGE)</Btn>
        <Btn onClick={() => go(`ZINCRBY board 60 ${who}`, { side: "both", trace: [], found: who, text: "The hash table finds the player. The skip list puts the player at the new place. The entry in the hash table stays as it is, because it still leads to the same player." })}>Add 60 points (ZINCRBY)</Btn>
      </div>
      {!ran && <p style={{ margin: 0 }}>Press a button to see which of the two structures Redis uses.</p>}
      <Ran last={h.last} />
      {ran && (
        <p style={{ margin: 0 }} aria-live="polite">
          {ran.text}
        </p>
      )}
      <div className="panel" style={lit("skip")}>
        <h4>Skip list: players in order of score{used("skip")}</h4>
        <SkipLanes zsl={v.zsl} trace={ran?.trace ?? []} found={ran?.found} />
      </div>
      <div className="panel" style={lit("dict")}>
        <h4>Hash table: players by name{used("dict")}</h4>
        <DictTables dict={v.dict} hit={ran && ran.side !== "skip" ? ran.found : undefined} label={(e) => e.key} />
      </div>
    </LabFrame>
  );
}

/* ----------------------------------------------------------------- memory */

export function MemoryLab({ variant = "" }: { variant?: string }) {
  if (variant === "info") return <MemoryInfoLab />;
  if (variant === "defrag") return <MemoryDefragLab />;
  return variant === "pages" ? <PagesLab /> : <LedgerLab />;
}
const FIELDS = Array.from({ length: 10 }, (_, i) => `f${i}`);
/** The parts of a key in plain words. Other names are shown as the simulator gives them. */
const PART: Record<string, string> = {
  "Object + key + value": "Key name and value together, with a header",
  "Object + key": "Key name, with a header",
  "Value (SDS)": "Value, in a block of its own",
  Listpack: "All fields and values, packed in one block (listpack)",
};
function LedgerLab() {
  const h = useRedis(["SET user:1 John"]);
  const [key, setKey] = useState("user:1");
  const [val, setVal] = useState("John");
  const [ttl, setTtl] = useState(false);
  const keys = [...h.redis.db.values()];
  const rows = keys.flatMap((k) => {
    const grouped = new Map<string, { label: string; n: number; requested: number; allocated: number }>();
    for (const p of h.redis.memoryParts(k)) {
      const g = grouped.get(p.label) ?? { label: p.label, n: 0, requested: 0, allocated: 0 };
      grouped.set(p.label, { label: p.label, n: g.n + 1, requested: g.requested + p.requested, allocated: g.allocated + p.allocated });
    }
    return [...grouped.values()].map((g) => ({ ...g, key: k.key, enc: k.value.enc }));
  });
  const asked = rows.reduce((n, r) => n + r.requested, 0);
  const got = rows.reduce((n, r) => n + r.allocated, 0);
  const allocs = rows.reduce((n, r) => n + r.n, 0);
  const total = h.redis.usedMemory();
  const payload = keys.reduce((n, k) => n + k.key.length + payloadOf(k.value, h.redis), 0);
  const store = (lines: string[]) => {
    h.run("FLUSHALL");
    for (const l of lines) h.run(l);
  };
  const save = (v = val, ex = ttl) => h.run(`SET ${q(key)} ${q(v)}${ex ? " EX 3600" : ""}`);
  const why = !key ? "Type a name for the key first, for example user:1." : keys.length > 40 ? "The lab stops at 41 keys. Press Delete all keys to go on." : "";
  return (
    <LabFrame id="memory" onReset={() => (h.reset(), setKey("user:1"), setVal("John"), setTtl(false))}>
      <form className="row end" onSubmit={(e) => (e.preventDefault(), !why && save())}>
        <Field label="Key name" size="w-m" value={key} maxLength={300} onChange={(e) => setKey(e.target.value)} />
        <Field label="Value" value={val} maxLength={5000} onChange={(e) => setVal(e.target.value)} />
        <label className="check">
          <input type="checkbox" checked={ttl} onChange={(e) => setTtl(e.target.checked)} /> Delete it after an hour (TTL)
        </label>
        <Btn kind="primary" type="submit" disabled={!!why}>
          Save (SET)
        </Btn>
      </form>
      {why && <Why>{why}</Why>}
      <div className="presets" role="group" aria-label="Examples">
        <button type="button" disabled={!!why} onClick={() => (setVal("v".repeat(100)), save("v".repeat(100)))}>
          Save a value of 100 bytes
        </button>
        <button type="button" onClick={() => store(FIELDS.map((f) => `SET user:1:${f} v`))}>
          Save 10 facts as 10 keys
        </button>
        <button type="button" onClick={() => store([`HSET user:1 ${FIELDS.map((f) => `${f} v`).join(" ")}`])}>
          Save 10 facts as one hash
        </button>
        <button type="button" onClick={() => h.run("FLUSHALL")} disabled={!keys.length}>
          Delete all keys
        </button>
      </div>
      <Stats
        items={[
          ["Your data (names and values)", `${payload.toLocaleString("en-US")} B`],
          ["Memory in total", `${total} B`],
          ["Blocks of memory", allocs],
          ["Bytes in these blocks", `${got} B`],
          ["Tables that find the keys", `${total - got} B`],
        ]}
      />
      <p style={{ margin: 0 }}>
        {keys.length ? `Only ${payload.toLocaleString("en-US")} of ${bytesOf(total)} are your data. The other ${bytesOf(total - payload)} are overhead: what Redis needs to describe and to find the data.` : "There are no keys now. Save one to see what it costs."}
      </p>
      {keys.length > 0 && (
        <>
          <h4 style={{ margin: 0 }}>{keys.length === 1 ? "The key that is saved now" : `The ${keys.length} keys that are saved now`}</h4>
          <div className="scroll" tabIndex={0} role="group" aria-label="Memory blocks of each key">
            <table className="fit">
              <thead>
                <tr>
                  <th>Key</th>
                  <th>What is in the block</th>
                  <th>Needed</th>
                  <th>Got</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.key}/${r.label}`}>
                    <td className="mono small">{show(r.key, 30)}</td>
                    <td>
                      {PART[r.label] ?? r.label}
                      {r.n > 1 ? ` × ${r.n}` : ""} <span className="muted small">({r.enc})</span>
                    </td>
                    <td>{r.requested} B</td>
                    <td>{r.allocated} B</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            Memory comes in blocks of fixed sizes. Redis needs {asked} B here and gets {got} B, because each block is rounded up to the next size. &quot;B&quot; means bytes. The word in brackets is the encoding.
          </p>
        </>
      )}
    </LabFrame>
  );
}
function payloadOf(v: Value, r: MiniRedis): number {
  if (v.type === "string") return v.s.length;
  if (v.type === "hash") return r.hashPairs(v).reduce((n, [f, x]) => n + f.length + x.length, 0);
  return 0;
}

const PER_PAGE = 16;
const PAGES = 24;
interface Heap {
  cells: boolean[];
  rnd: number;
  text: string;
}
const HEAP_START: Heap = { cells: Array.from({ length: PER_PAGE * PAGES }, (_, i) => i < PER_PAGE * 20), rnd: 9, text: "20 pages are full of data, and 4 pages are empty." };
const lcg = (x: number) => (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
function PagesLab() {
  const [h, setH] = useState<Heap>(HEAP_START);
  const [pct, setPct] = useState(50);
  const live = h.cells.filter(Boolean).length;
  const pagesOf = (cells: boolean[]) => Array.from({ length: PAGES }, (_, p) => cells.slice(p * PER_PAGE, (p + 1) * PER_PAGE).some(Boolean)).filter(Boolean).length;
  const held = pagesOf(h.cells);
  const ratio = live ? (held * PER_PAGE) / live : 0;
  const back = (cells: boolean[]) => {
    const n = held - pagesOf(cells);
    return n ? `${plural(n, "page")} became empty, so Redis can give ${n === 1 ? "it" : "them"} back.` : "No page became empty, so Redis can't give any back.";
  };
  const fill = () => {
    let left = 48;
    // The allocator prefers free slots on pages that are already in use.
    const order = Array.from({ length: PAGES }, (_, p) => p).sort((a, b) => Number(h.cells.slice(b * PER_PAGE, (b + 1) * PER_PAGE).some(Boolean)) - Number(h.cells.slice(a * PER_PAGE, (a + 1) * PER_PAGE).some(Boolean)) || a - b);
    const cells = h.cells.slice();
    for (const p of order)
      for (let i = p * PER_PAGE; i < (p + 1) * PER_PAGE && left; i++) {
        if (cells[i]) continue;
        cells[i] = true;
        left--;
      }
    const more = pagesOf(cells) - held;
    setH({ ...h, cells, text: `Added ${plural(48 - left, "block")}. ${more ? `The gaps on used pages were filled first. Then ${plural(more, "more page")} had to be used.` : "They all went into gaps on pages that were already in use."}` });
  };
  const random = () => {
    let r = h.rnd;
    const cells = h.cells.slice();
    const on = cells.flatMap((c, i) => (c ? [i] : []));
    const kill = Math.round((on.length * pct) / 100);
    for (let k = 0; k < kill; k++) {
      r = lcg(r);
      cells[on.splice((r >> 8) % on.length, 1)[0]] = false;
    }
    setH({ cells, rnd: r, text: `Deleted ${plural(kill, "block")}, here and there. ${back(cells)}` });
  };
  const range = () => {
    const on = h.cells.flatMap((c, i) => (c ? [i] : []));
    const kill = new Set(on.slice(0, Math.round((on.length * pct) / 100)));
    const cells = h.cells.map((c, i) => c && !kill.has(i));
    setH({ ...h, cells, text: `Deleted ${plural(kill.size, "block")} that lay next to each other. ${back(cells)}` });
  };
  const verdict = !live ? "There is no data left." : ratio <= 1.1 ? "This is good. There are almost no gaps." : ratio <= 1.5 ? "There are some gaps. This is normal." : "This is bad. A big part of the memory is gaps.";
  return (
    <LabFrame id="memory" onReset={() => setH(HEAP_START)}>
      <p style={{ margin: 0 }}>Each box is one page of memory. A page has room for 16 blocks. A coloured block holds data, and an empty block is a gap.</p>
      <div className="row end">
        <Range label="How much to delete" value={pct} min={10} max={90} step={10} unit="% of the data" onChange={setPct} />
        <Btn kind="primary" onClick={random} disabled={!live}>
          Delete blocks here and there
        </Btn>
        <Btn onClick={range} disabled={!live}>
          Delete neighbouring blocks
        </Btn>
        <Btn onClick={fill} disabled={live === h.cells.length}>
          Add 48 blocks
        </Btn>
      </div>
      {live === h.cells.length && <Why>Every page is full. Delete some blocks before you add more.</Why>}
      {!live && <Why>There is nothing to delete. Add some blocks first.</Why>}
      <Stats
        items={[
          ["Blocks with data", live],
          ["Pages in use", `${held} of ${PAGES}`],
          ["Memory in use ÷ data", ratio ? ratio.toFixed(2) : "no data", ratio > 1.5 ? "bad" : ratio && ratio <= 1.1 ? "good" : undefined],
        ]}
      />
      <div className="heap" role="img" aria-label={`${PAGES} pages. ${held} of them hold data.`}>
        {Array.from({ length: PAGES }, (_, p) => {
          const c = h.cells.slice(p * PER_PAGE, (p + 1) * PER_PAGE);
          return (
            <div key={p} className={`pg ${c.some(Boolean) ? "" : "freed"}`}>
              {c.map((x, i) => (
                <i key={i} className={x ? "" : "off"} />
              ))}
            </div>
          );
        })}
      </div>
      <p style={{ margin: 0 }} aria-live="polite">
        {h.text} {verdict}
      </p>
      <p className="small muted" style={{ margin: 0 }}>
        1.00 means that the pages hold only data. 2.00 means that they take twice as much memory as the data needs. In a real server, the line mem_fragmentation_ratio shows a similar number.
      </p>
    </LabFrame>
  );
}
