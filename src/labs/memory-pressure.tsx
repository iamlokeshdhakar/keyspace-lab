"use client";
import { useMemo, useReducer, useState } from "react";
import { Btn, LabFrame, Log, Pick, Range, Seg, Stats } from "@/components/ui";
import { evictionScore, POLICIES, type Policy } from "@/engine/evict";
import { usePlay } from "@/lib/usePlay";
import { hitRates, perfectLru, replay, SHOP, skewedReads, type Access, type Workload } from "@/sims/evictlab";
import { expiriesPerSecond, expiryReducer, initExpiry, messageDelay, type TtlMode } from "@/sims/expiry";
import { plural } from "@/lib/words";

/* --------------------------------------------------------------- eviction */

const CAP = 12;
const EV_START: Access[] = [..."abcdefgh"].map((k, i) => ({ t: "set" as const, key: k, ttl: i % 3 === 0 ? 300 + i * 60 : undefined }));
/** What each rule deletes first. */
const WHICH: Record<string, string> = {
  lru: "the key that nobody has used for the longest time (least recently used)",
  lfu: "the key with the lowest counter, so one that is used rarely (least frequently used)",
  lrm: "the key that nobody has written for the longest time (least recently modified). Reading a key does not help it",
  random: "a random key",
  ttl: "the key with the shortest time left",
};
const meaning = (p: Policy) => {
  if (p === "noeviction") return "Redis deletes nothing. When the memory is full, it refuses new data.";
  const [scope, rule] = p.split("-");
  return `Redis deletes ${WHICH[rule]}. ${scope === "allkeys" ? "It can choose from all keys." : "It can choose only from keys that have a TTL."}`;
};
export function EvictionLab({ variant = "" }: { variant?: string }) {
  if (variant === "compare") return <CompareLab />;
  return variant === "sampling" ? <SamplingLab /> : <ArenaLab />;
}
const nameAt = (n: number) => (n < 26 ? String.fromCharCode(97 + n) : `${String.fromCharCode(97 + (n % 26))}${Math.floor(n / 26)}`);
function ArenaLab() {
  const [acc, setAcc] = useState<Access[]>(EV_START);
  const [policy, setPolicy] = useState<Policy>("allkeys-lru");
  const [samples, setSamples] = useState("5");
  const [act, setAct] = useState<"get" | "set" | "bless">("get");
  const r = replay(acc, { policy, samples: Number(samples), capacity: CAP });
  const made = new Set(acc.flatMap((a) => (a.t === "wait" ? [] : [a.key]))).size;
  const push = (...a: Access[]) => setAcc([...acc, ...a].slice(-600));
  const last = r.evictions[r.evictions.length - 1];
  const lastWasNow = last?.step === acc.length - 1;
  const cells = [...r.metas.values()];
  const eligible = (k: (typeof cells)[number]) => (policy.startsWith("allkeys") || k.expireAt !== null) && !r.blessed.has(k.key);
  const exact = policy === "noeviction" || policy.endsWith("random") ? null : cells.filter(eligible).reduce<(typeof cells)[number] | null>((b, m) => (!b || evictionScore(m, policy, r.now) > evictionScore(b, policy, r.now) ? m : b), null);
  const describe = (m: (typeof cells)[number]) =>
    policy.endsWith("lfu") ? `counter ${m.freq}` : policy === "volatile-ttl" ? (m.expireAt ? `${Math.round((m.expireAt - r.now) / 1000)} s left` : "no TTL") : `${policy.endsWith("lrm") ? "written" : "used"} ${Math.round((r.now - m.lru) / 1000)} s ago`;
  const open = cells.filter((m) => !r.blessed.has(m.key));
  const refusedWhy = policy === "noeviction" ? "This rule never deletes a key, so new keys are refused." : policy.startsWith("volatile") && cells.every((m) => m.expireAt === null) ? "No key has a TTL, so this rule has nothing that it may delete. It behaves like noeviction." : !cells.some(eligible) ? "Every key that this rule could delete is protected, and the memory is at 1.25 times the limit. Now Redis refuses new keys." : "";
  return (
    <LabFrame id="eviction" onReset={() => setAcc(EV_START)}>
      <div className="row end">
        <Pick label="Rule (maxmemory-policy)" value={policy} options={POLICIES} onChange={(p) => setPolicy(p as Policy)} />
        <Pick label="Keys to check (maxmemory-samples)" value={samples} options={["1", "3", "5", "10"]} onChange={setSamples} />
      </div>
      <p style={{ margin: 0 }}>
        <strong>{policy}:</strong> {meaning(policy)}
      </p>
      <div className="row end">
        <Btn kind="primary" onClick={() => push({ t: "set", key: nameAt(made) })}>
          Add a key
        </Btn>
        <Btn onClick={() => push({ t: "set", key: nameAt(made), ttl: 120 + ((made * 97) % 600) })}>Add a key with a TTL</Btn>
        <Btn onClick={() => push({ t: "wait", s: 60 })}>Wait a minute</Btn>
        <Btn onClick={() => push(...open.map((m) => ({ t: "bless" as const, key: m.key })))} disabled={!open.length}>
          Protect every key (BLESS)
        </Btn>
      </div>
      <div className="row">
        <Seg label="What happens when you press a key" value={act} options={[["get", "Press a key to read it"], ["set", "Press a key to write it"], ["bless", "Press a key to protect it (BLESS)"]]} onChange={setAct} />
      </div>
      <div className="grid-keys" role="group" aria-label="Keys in memory">
        {cells.map((m) => (
          <button key={m.key} type="button" className={`kcard ${m.expireAt !== null ? "ttl" : ""} ${exact === m && cells.length >= CAP ? "cand" : ""}`} aria-pressed={r.blessed.has(m.key)} onClick={() => push(act === "bless" ? { t: "bless", key: m.key } : { t: act, key: m.key, ttl: act === "set" && m.expireAt ? 300 : undefined })}>
            <b>{m.key}</b>
            {describe(m)}
            {m.expireAt !== null && policy !== "volatile-ttl" ? ", has a TTL" : ""}
            {r.blessed.has(m.key) ? ", protected" : ""}
          </button>
        ))}
        {Array.from({ length: Math.max(0, CAP - cells.length) }, (_, i) => (
          <div key={i} className="kcard empty">
            free
          </div>
        ))}
      </div>
      <p style={{ margin: 0 }} aria-live="polite" className={/refused/.test(r.last) ? "verdict no" : ""}>
        {r.last}
        {lastWasNow && !policy.endsWith("random") ? ` It checked ${[...last.sampled].sort().join(", ")}. By the rule, ${last.key} was ${last.trueRank === 1 ? "the best choice" : `only choice number ${last.trueRank}`} of ${plural(last.eligible, "key")}.` : ""}
      </p>
      {r.refused > 0 && refusedWhy && <p style={{ margin: 0 }}>{refusedWhy}</p>}
      <Stats items={[["Keys in memory (the limit is 12)", cells.length, cells.length > CAP ? "bad" : undefined], ["Keys deleted to make room", r.evictions.length], ["New keys refused", r.refused, r.refused ? "bad" : undefined], ["Reads that found the key", r.hits]]} />
      <p className="small muted" style={{ margin: 0 }}>
        A dashed border means that the key has a TTL. A filled box means that the key is protected.{exact && cells.length >= CAP ? " The box with the thick border is the best key to delete by this rule. Redis checks only a few keys, so it may choose another one." : ""} When you change the rule, the lab repeats your {acc.length} steps from the beginning with the new rule.
      </p>
    </LabFrame>
  );
}

const ITEMS = 600;
const ROOM = 200;
function SamplingLab() {
  const [policy, setPolicy] = useState<Policy>("allkeys-lru");
  const [n, setN] = useState(1500);
  const [seed, setSeed] = useState(21);
  const { runs, perfect } = useMemo(() => {
    const accesses = skewedReads(n, ITEMS, seed);
    return { runs: [1, 5, 10].map((samples) => ({ samples, r: replay(accesses, { policy, samples, capacity: ROOM, fillOnMiss: true, seed }) })), perfect: perfectLru(accesses, ROOM) };
  }, [n, seed, policy]);
  return (
    <LabFrame id="eviction" onReset={() => (setPolicy("allkeys-lru"), setN(1500), setSeed(21))}>
      <div className="row end">
        <Pick label="Rule (maxmemory-policy)" value={policy} options={["allkeys-lru", "allkeys-lfu"]} onChange={(p) => setPolicy(p as Policy)} />
        <Range label="Page views" value={n} min={1000} max={3000} step={500} onChange={setN} />
        <Btn onClick={() => setSeed(seed + 1)}>Use other page views</Btn>
      </div>
      <p style={{ margin: 0 }}>
        A shop has {ITEMS} products, and the cache has room for {ROOM}. A few products are much more popular than the rest. Each line below gets the same {n.toLocaleString("en-US")} page views. A mark is one deleted key. A mark at the left edge means that Redis deleted the best key. A mark further to the right means a worse choice.
      </p>
      {runs.map(({ samples, r }) => {
        const ev = r.evictions;
        const avg = ev.length ? ev.reduce((s, e) => s + e.trueRank, 0) / ev.length : 0;
        const hit = Math.round((r.hits / Math.max(1, r.hits + r.misses)) * 100);
        return (
          <div key={samples}>
            <div className="alloc-h">
              <b>{samples === 1 ? "Checks 1 key" : `Checks ${samples} keys`}</b>
              <span>
                average choice: number {avg.toFixed(0)} of {ROOM} (1 is the best), hit rate {hit}%
              </span>
            </div>
            <div className="dots" style={{ height: 30 }} role="img" aria-label={`Checks ${samples}: the average choice is number ${avg.toFixed(0)} of ${ROOM}`}>
              {ev.slice(-300).map((e, i) => (
                <i key={i} className={e.trueRank > ROOM / 4 ? "no" : ""} style={{ left: `${1 + ((e.trueRank - 1) / ROOM) * 98}%`, top: 6, opacity: 0.35 }} />
              ))}
            </div>
          </div>
        );
      })}
      <p style={{ margin: 0 }}>
        For comparison: a perfect LRU, which always deletes the key that was unused for the longest time, has a hit rate of {Math.round(perfect * 100)}% with the same page views.
      </p>
    </LabFrame>
  );
}

const STORIES: [Workload, string, string, [string, string, string]][] = [
  ["steady", "The same items stay popular", "All day long, 9 of 10 page views go to the same 80 items.", ["In the morning", "At noon", "In the evening"]],
  ["scan", "A program reads everything once", "In the night, a program reads each of the 1,000 items once. In the morning the visitors come back.", ["Before the program", "While it runs", "In the morning"]],
  ["trend", "Other items become popular", "A new season begins. From now on, 80 other items are popular, and hardly anybody looks at the old ones.", ["Before the change", "Just after it", "A little later"]],
];
const THREE: Policy[] = ["allkeys-lru", "allkeys-lfu", "allkeys-random"];
function CompareLab() {
  const [kind, setKind] = useState<Workload>("steady");
  const [seed, setSeed] = useState(21);
  const rows = useMemo(() => THREE.map((p) => ({ p, rates: hitRates(kind, p, seed).map(Math.round) })), [kind, seed]);
  const [, title, story, parts] = STORIES.find(([k]) => k === kind)!;
  const end = rows.map((r) => r.rates[2]);
  const best = Math.max(...end);
  return (
    <LabFrame id="eviction" title="LRU, LFU or random?" onReset={() => (setKind("steady"), setSeed(21))}>
      <p style={{ margin: 0 }}>
        A shop has {SHOP.items.toLocaleString("en-US")} items, and the cache has room for {SHOP.room}. Three caches get exactly the same page views. Only the rule is different.
      </p>
      <Seg named label="What happens in the shop?" value={kind} options={STORIES.map(([k, t]) => [k, t] as const)} onChange={setKind} />
      <p style={{ margin: 0 }}>{story}</p>
      {parts.map((part, i) => (
        <div key={part} className="stack" style={{ gap: 6 }}>
          <h4 style={{ margin: 0 }}>{part}</h4>
          <div className="bars" role="img" aria-label={`${title}. ${part}: ${rows.map((r) => `${r.p} ${r.rates[i]}%`).join(", ")}`}>
            {rows.map((r) => (
              <div key={r.p} className="bar">
                <span className="mono small">{r.p.replace("allkeys-", "")}</span>
                <span className="t">
                  <i style={{ width: `${r.rates[i]}%` }} />
                </span>
                <span className="v">{r.rates[i]}%</span>
              </div>
            ))}
          </div>
        </div>
      ))}
      <p style={{ margin: 0 }} aria-live="polite">
        At the end, {rows.filter((r) => r.rates[2] === best).map((r) => r.p).join(" and ")} {end.filter((x) => x === best).length > 1 ? "have" : "has"} the best hit rate, with {best}%.
      </p>
      <Btn onClick={() => setSeed(seed + 1)}>Use other page views</Btn>
      <p className="small muted" style={{ margin: 0 }}>Each bar shows the hit rate: how many of 100 page views find the item in the cache.</p>
    </LabFrame>
  );
}

/* ------------------------------------------------------------- expiration */

export function ExpirationLab({ variant = "" }: { variant?: string }) {
  if (variant === "message") return <MessageLab />;
  return variant === "jitter" ? <JitterLab /> : <TimelineLab />;
}
const secs = (t: number) => `${(t / 1000).toFixed(1)} s`;
const KEYS = 80;
const LIFE: [TtlMode, string][] = [["spread", "between 1 and 20 s"], ["same", "all 10 s"], ["jitter", "10 s plus 0 to 4 s"]];
function TimelineLab() {
  const [s, go] = useReducer(expiryReducer, undefined, () => initExpiry("spread", true, KEYS));
  const [play, setPlay] = usePlay(() => go({ type: "tick", cycles: 2 }), 200);
  const dead = s.keys.filter((k) => !k.gone && k.expireAt <= s.now).length;
  const live = s.keys.filter((k) => !k.gone && k.expireAt > s.now).length;
  const by = (w: "lazy" | "active") => s.keys.filter((k) => k.gone === w).length;
  return (
    <LabFrame id="expiration" onReset={() => (setPlay(false), go({ type: "reset", mode: s.mode }))}>
      <div className="row end">
        <Pick label="How long the keys live (TTL)" value={LIFE.find(([m]) => m === s.mode)?.[1] ?? ""} options={LIFE.map(([, t]) => t)} onChange={(v) => go({ type: "reset", mode: LIFE.find(([, t]) => t === v)?.[0] ?? "spread" })} />
        <label className="check">
          <input type="checkbox" checked={s.active} onChange={(e) => go({ type: "active", on: e.target.checked })} /> Background cleaning
        </label>
      </div>
      <div className="row">
        <Btn kind="primary" onClick={() => setPlay(!play)}>
          {play ? "Pause" : "Play"}
        </Btn>
        <Btn onClick={() => go({ type: "tick" })}>0.1 seconds later</Btn>
        <Btn onClick={() => go({ type: "tick", cycles: 10 })}>1 second later</Btn>
      </div>
      <Stats items={[["Clock", secs(s.now)], ["Keys that can still be read", live], ["Expired, but still in memory", dead, dead ? "bad" : undefined], ["Deleted by the cleaning", by("active")], ["Deleted by a read", by("lazy")]]} />
      <p className="small muted" style={{ margin: 0 }}>
        Each square is one key. Its colour shows how much time is left. A red square has expired but still uses memory. An empty square is deleted. Press a square to read that key. A new choice of TTL starts again at 0 seconds.
      </p>
      <div className="expgrid" role="group" aria-label="Keys. Press one to read it.">
        {s.keys.map((k) => {
          const st = k.gone ? "gone" : k.expireAt <= s.now ? "dead" : "alive";
          return (
            <button key={k.id} type="button" className={st} onClick={() => go({ type: "read", id: k.id })} title={`GET k${k.id}`} aria-label={`k${k.id}: ${st === "alive" ? `${secs(k.expireAt - s.now)} left` : st === "dead" ? "expired, still in memory" : "deleted"}`}>
              {st === "alive" && <i style={{ height: `${Math.min(100, ((k.expireAt - s.now) / 20000) * 100)}%` }} />}
            </button>
          );
        })}
      </div>
      {live + dead === 0 && <p style={{ margin: 0 }}>All keys are deleted. Press Reset to start again.</p>}
      <Log entries={s.log} unit={secs} />
    </LabFrame>
  );
}
const OTHERS = ["0", "1,000", "10,000", "100,000", "1,000,000"] as const;
const READS: [string, string, number | null][] = [["never", "Nobody", null], ["5", "After 5 seconds", 5], ["60", "After 60 seconds", 60]];
const long = (s: number) => (s < 1 ? `${Math.round(s * 1000)} ms` : s < 120 ? `${Math.round(s)} seconds` : `${Math.round(s / 60)} minutes`);
function MessageLab() {
  const [others, setOthers] = useState<(typeof OTHERS)[number]>("1,000");
  const [read, setRead] = useState("never");
  const at = READS.find(([k]) => k === read)![2];
  const d = messageDelay(Number(others.replaceAll(",", "")), at);
  const byRead = at !== null && d.worst === at;
  return (
    <LabFrame id="expiration" title="When does the message come?" onReset={() => (setOthers("1,000"), setRead("never"))}>
      <p style={{ margin: 0 }}>The key auction:7 has a TTL, and it is over at 12:00:00. A program waits for the message that the key has expired. When does it get the message?</p>
      <Seg named label="Other keys with a TTL on this server" value={others} options={OTHERS.map((o) => [o, o] as const)} onChange={setOthers} />
      <Seg named label="Who asks for auction:7 after 12:00:00?" value={read} options={READS.map(([k, t]) => [k, t] as const)} onChange={setRead} />
      <Stats
        items={[
          ["On average, the message is late by", long(d.average), d.average > 10 ? "bad" : undefined],
          ["In the worst case, it is late by", long(d.worst), d.worst > 10 ? "bad" : undefined],
        ]}
      />
      <p style={{ margin: 0 }} aria-live="polite">
        {byRead ? `The read after ${at} seconds finds that the time is over. Redis deletes the key and sends the message at that moment, at the latest.` : `The cleaning finds the key. It checks about 200 keys in a second, so with ${others} other keys it needs up to ${long(d.worst)} to come to this one.`}
      </p>
      <p className="small muted" style={{ margin: 0 }}>This is for a server on which only few of the keys with a TTL have expired. If many have expired, the cleaning works harder and is quicker.</p>
    </LabFrame>
  );
}
/** The most bars that fit side by side on a phone. */
const BARS = 60;
function JitterLab() {
  const [jitter, setJitter] = useState(0);
  const [keys, setKeys] = useState(1000);
  const [ttl, setTtl] = useState(60);
  const per = expiriesPerSecond(keys, ttl * 1000, jitter);
  const peak = Math.max(...per);
  const spread = per.findLastIndex(Boolean) - per.findIndex(Boolean) + 1;
  const extra = Math.round((ttl * jitter) / 100);
  const wide = Math.ceil(per.length / BARS);
  const bars = Array.from({ length: Math.ceil(per.length / wide) }, (_, i) => ({ from: i * wide, n: Math.max(...per.slice(i * wide, (i + 1) * wide)) }));
  const count = (n: number) => n.toLocaleString("en-US");
  return (
    <LabFrame id="expiration" onReset={() => (setJitter(0), setKeys(1000), setTtl(60))}>
      <div className="row">
        <Range label="Random extra time (jitter)" value={jitter} min={0} max={50} step={5} unit="% of the TTL" onChange={setJitter} />
        <Range label="Keys saved at the same moment" value={keys} min={100} max={5000} step={100} onChange={setKeys} />
        <Range label="TTL" value={ttl} min={20} max={120} step={10} unit=" s" onChange={setTtl} />
      </div>
      <Stats items={[["Most keys that expire in one second", count(peak), peak > keys / 4 ? "bad" : "good"], ["Seconds from the first to the last", spread]]} />
      <div className="wave" style={{ gap: 1 }} role="img" aria-label={`Keys that expire in each second. The most in one second is ${count(peak)}.`}>
        {bars.map(({ from, n }) => (
          <i key={from} className={n > keys / 4 ? "bad" : ""} style={{ height: n ? `${Math.max(1, (n / peak) * 100)}%` : 0 }} title={`second ${from}: ${count(n)} keys`} />
        ))}
      </div>
      <div className="alloc-h" style={{ margin: 0 }}>
        <span>0 s: the keys are saved</span>
        <span>{per.length} s</span>
      </div>
      <p style={{ margin: 0 }}>
        {jitter === 0
          ? `All keys live exactly ${ttl} seconds, so all ${count(keys)} expire in the same second. If they are popular, the database gets up to ${count(peak)} extra queries at once. This is bad.`
          : `Each key lives ${ttl} seconds plus a random 0 to ${extra} seconds. The same number of keys expire, but not at once. In the busiest second the database gets up to ${count(peak)} extra queries.`}
      </p>
      <p className="small muted" style={{ margin: 0 }}>{wide === 1 ? "Each bar stands for one second and shows how many keys expire in it." : `Each bar stands for ${wide} seconds and shows the busiest one of them.`} The highest bar always fills the height, so look at the number above, not at the height.</p>
    </LabFrame>
  );
}
