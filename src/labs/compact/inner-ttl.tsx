"use client";
import { useState } from "react";
import { Btn, LabFrame, Log, Notes, Pick, Seg, Stats } from "@/components/ui";
import { DictTables, show, ValueView } from "@/components/views";
import { subTtls, type HashVal, type SetVal } from "@/engine/redis";
import { fmtBytes } from "@/engine/sizes";
import { Ran } from "../shared";
import { useBench } from "../useBench";

const HASH = {
  id: "hash",
  title: "A TTL for one field",
  key: "session:7",
  setup: "HSET session:7 user ana cart 3 code 4821",
  limit: "hash-max-listpack-entries",
  all: ["user", "cart", "code", "ip", "lang", "theme", "device", "page"],
  start: "code",
  one: "field",
  P: "H",
  word: "FIELDS",
  count: "HLEN",
  read: "HGETALL",
};
const SET: typeof HASH = {
  id: "set",
  title: "A TTL for one member",
  key: "online",
  setup: "SADD online 101 102 103",
  limit: "set-max-listpack-entries",
  all: ["101", "102", "103", "104", "105", "106", "107", "108"],
  start: "101",
  one: "member",
  P: "S",
  word: "MEMBERS",
  count: "SCARD",
  read: "SMEMBERS",
};
type Entry = { at: number; text: string; kind: "info" | "good" | "bad" };

/** The clock moves only when a button says so. So nothing expires while somebody reads. */
export function InnerTtlLab({ kind }: { kind: "hash" | "set" }) {
  const c = kind === "hash" ? HASH : SET;
  const KEY = c.key;
  const h = useBench([c.setup], { config: { [c.limit]: "4" } });
  const [who, setWho] = useState(c.start);
  const [secs, setSecs] = useState("10");
  const [cleaner, setCleaner] = useState<"off" | "on">("off");
  const [log, setLog] = useState<Entry[]>([]);
  const kv = h.redis.lookup(KEY, "peek");
  const v = kv && (kv.value.type === "hash" || kv.value.type === "set") ? kv.value : null;
  const ttl = v ? subTtls(v) : undefined;
  const stored = v ? names(v) : [];
  const live = !v ? 0 : v.type === "hash" ? h.redis.hashPairs(v).length : h.redis.setMembers(v).length;
  const now = h.bench.now;
  const longest = Math.max(10_000, ...[...(ttl?.values() ?? [])].map((t) => t - now));
  const next = c.all.find((n) => !stored.includes(n));
  const reset = () => (h.reset(), setLog([]), setWho(c.start), setSecs("10"), setCleaner("off"));
  const skip = (s: number) => {
    const gone = h.act((b) => (b.skip(s * 1000), cleaner === "on" ? b.redis.activeSubexpire() : []));
    const list = gone.map((g) => g.name).join(", ");
    setLog((l) => [...l, { at: now + s * 1000, kind: gone.length ? "bad" : "info", text: gone.length ? `The background cleaning deleted: ${list}.` : `${s} seconds passed. ${cleaner === "on" ? "The background cleaning found nothing to delete." : `Nobody asked for a ${c.one}, so nothing was deleted.`}` }]);
  };
  return (
    <LabFrame id={c.id} title={c.title} onReset={reset}>
      <div className="row end">
        <Pick label={kind === "hash" ? "Field" : "Member"} size="w-s" value={who} options={c.all} onChange={setWho} />
        <Pick label="Seconds" size="w-s" value={secs} options={["5", "10", "30"]} onChange={setSecs} />
        <Btn kind="primary" onClick={() => h.run(`${c.P}EXPIRE ${KEY} ${secs} ${c.word} 1 ${who}`)}>
          Give it a time ({c.P}EXPIRE)
        </Btn>
        <Btn onClick={() => h.run(`${c.P}TTL ${KEY} ${c.word} 1 ${who}`)}>Time left ({c.P}TTL)</Btn>
        <Btn onClick={() => h.run(`${c.P}PERSIST ${KEY} ${c.word} 1 ${who}`)}>Remove the time ({c.P}PERSIST)</Btn>
      </div>
      <div className="row">
        {kind === "hash" ? (
          <>
            <Btn onClick={() => h.run(`HGET ${KEY} ${who}`)}>Read the field (HGET)</Btn>
            <Btn onClick={() => h.run(`HSET ${KEY} ${who} new`)}>Save a new value (HSET)</Btn>
          </>
        ) : (
          <>
            <Btn onClick={() => h.run(`SISMEMBER ${KEY} ${who}`)}>Is it there? (SISMEMBER)</Btn>
            <Btn onClick={() => h.run(`SADD ${KEY} ${who}`)}>Add it again (SADD)</Btn>
            <Btn onClick={() => h.run(`SADDEX ${KEY} EX ${secs} MEMBERS 1 ${who}`)}>Add it with a time (SADDEX)</Btn>
          </>
        )}
        <Btn onClick={() => h.run(`${c.read} ${KEY}`)}>Read all ({c.read})</Btn>
        <Btn onClick={() => h.run(`${c.count} ${KEY}`)}>Count ({c.count})</Btn>
        <Btn onClick={() => next && h.run(kind === "hash" ? `HSET ${KEY} ${next} x` : `SADD ${KEY} ${next}`)} disabled={!next}>
          Add another {c.one}
        </Btn>
      </div>
      <div className="row">
        <Btn onClick={() => skip(5)}>5 seconds pass</Btn>
        <Btn onClick={() => skip(20)}>20 seconds pass</Btn>
        <Seg named label="Background cleaning" value={cleaner} onChange={setCleaner} options={[["off", "Off"], ["on", "On"]]} />
      </div>
      <Ran last={h.last} />
      <Stats
        items={[
          ["Encoding (how it is stored)", v?.enc ?? "none"],
          [`${kind === "hash" ? "Fields" : "Members"} in memory (${c.count})`, stored.length],
          [`${kind === "hash" ? "Fields" : "Members"} that a reader gets (${c.read})`, live, live < stored.length ? "bad" : undefined],
          ["Memory, about", fmtBytes(kv ? h.redis.keyMemory(kv) : 0)],
        ]}
      />
      {!kv || !v ? (
        <p className="muted">The last {c.one} is gone, so Redis has deleted the key too. Add another {c.one} to create it again.</p>
      ) : (
        <>
          <div className="ttl-rows">
            {stored.map((n) => {
              const t = ttl?.get(n);
              const left = t === undefined ? null : t - now;
              return (
                <div key={n} className={`ttl-row ${left !== null && left <= 0 ? "late" : ""}`}>
                  <span>{show(n, 18)}</span>
                  <span className={left === null ? "" : "track"}>{left !== null && <i style={{ width: `${Math.max(0, Math.min(100, (left / longest) * 100))}%` }} />}</span>
                  <span>{left === null ? "no time limit" : left <= 0 ? "expired, still in memory" : `${left / 1000} s left`}</span>
                </div>
              );
            })}
          </div>
          {v.enc === "hashtable" ? <DictTables dict={v.dict} label={(e) => `${show(e.key, 12)}${ttl?.has(e.key) ? ` until ${(ttl.get(e.key) as number) / 1000} s` : ""}`} /> : <ValueView kv={kv} />}
        </>
      )}
      <Notes items={h.last?.notes ?? []} empty={`The last command didn't change how the ${kind} is stored.`} />
      {log.length > 0 && <Log entries={log} unit={(t) => `${t / 1000} s`} />}
    </LabFrame>
  );
}
/** Every field or member that needs memory, in the order in which it is stored. */
function names(v: HashVal | SetVal): string[] {
  if (v.enc === "hashtable") return v.dict.entries().map((e) => e.key);
  if (v.type === "set") return v.enc === "intset" ? v.ints.map(String) : v.items;
  return v.enc === "listpack" || v.enc === "listpackex" ? v.pairs.map((p) => p[0]) : v.tmpl.fields;
}
