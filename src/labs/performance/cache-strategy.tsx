"use client";
import { useReducer, useState } from "react";
import { Btn, LabFrame, Log, Pick, Seg, Stats } from "@/components/ui";
import { C_STRATEGIES, CACHE_TTL, cacheReducer, countStale, FLUSH_EVERY, initCache, isStale, raceSteps, replay, type CStrategy, type Policy, type RaceScenario } from "@/sims/cacheStrategy";

const NOTE: Record<CStrategy, string> = {
  aside: "Your program looks in the cache first. If nothing is there, it asks the database and saves a copy. After a change, it deletes the copy.",
  "read-through": "The same steps as cache-aside, but a library does them. Your program only asks the library.",
  "write-through": "Every change goes to the database and into the cache, before the user reads \"saved\".",
  "write-behind": `Every change goes into the cache only. Every ${FLUSH_EVERY} seconds, the waiting changes go to the database.`,
  "write-around": "Every change goes to the database only. An old copy stays in the cache until its time is over.",
  "refresh-ahead": "Like cache-aside. But if somebody reads the copy in the last quarter of its time, the program loads it again in the background.",
};
const name = (s: CStrategy) => C_STRATEGIES.find((x) => x[0] === s)![1];

function Strategies() {
  const [s, go] = useReducer(cacheReducer, "aside" as CStrategy, initCache);
  const live = s.cache && s.time < s.cache.expiresAt ? s.cache : null;
  return (
    <LabFrame id="cache-strategy" title="Six ways to use a cache" onReset={() => go({ type: "reset" })}>
      <Pick label="Way" value={name(s.strategy)} options={C_STRATEGIES.map((x) => x[1])} onChange={(v) => go({ type: "strategy", strategy: C_STRATEGIES.find((x) => x[1] === v)![0] })} />
      <p className="small muted" style={{ margin: 0 }}>
        {NOTE[s.strategy]}
      </p>
      <div className="row">
        <Btn kind="primary" onClick={() => go({ type: "read" })}>
          Read the price
        </Btn>
        <Btn onClick={() => go({ type: "write" })}>Change the price</Btn>
        <Btn onClick={() => go({ type: "tick", seconds: 1 })}>Wait 1 second</Btn>
        <Btn onClick={() => go({ type: "tick", seconds: 10 })}>Wait 10 seconds</Btn>
      </div>
      <div className="row" role="group" aria-label="Things that go wrong">
        <Btn onClick={() => go({ type: "outside" })}>Another program changes the database</Btn>
        <Btn kind="danger" onClick={() => go({ type: "restart" })}>
          Restart the cache
        </Btn>
        <Btn kind={s.db.up ? "danger" : ""} onClick={() => go({ type: "db", up: !s.db.up })}>
          {s.db.up ? "Stop the database" : "Start the database"}
        </Btn>
      </div>
      <div className="cols2">
        <div className="store cache">
          <h4>Redis, the cache</h4>
          <p>{live ? `price:42 = ${live.value}, for ${live.expiresAt - s.time} more seconds` : "price:42 isn't there"}</p>
          {s.pending.length > 0 && <p>Waiting for the database: {s.pending.join(", ")}</p>}
        </div>
        <div className={`store ${s.db.up ? "disk" : "bad"}`}>
          <h4>Database{s.db.up ? "" : ", not answering"}</h4>
          <p>price = {s.db.value}</p>
          <p>The newest price that a user has saved: {s.truth}</p>
        </div>
      </div>
      <Stats
        items={[
          ["Time", `${s.time} s`],
          ["Hit rate", s.stats.reads ? `${Math.round((s.stats.hits / s.stats.reads) * 100)}%` : "no reads yet"],
          ["Database reads", s.stats.dbReads],
          ["Database writes", s.stats.dbWrites],
          ["Old prices given", s.stats.stale, s.stats.stale ? "bad" : undefined],
          ["Saved changes that got lost", s.stats.lost, s.stats.lost ? "bad" : undefined],
          ["Failed requests", s.stats.failed, s.stats.failed ? "bad" : undefined],
        ]}
      />
      <p className="small muted" style={{ margin: 0 }}>
        A copy lives for {CACHE_TTL} seconds.
      </p>
      <Log entries={s.log} unit={(t) => `${t} s`} />
    </LabFrame>
  );
}

const POLICIES: [Policy, string][] = [
  ["delete", "Delete the copy"],
  ["update", "Write the new price"],
  ["versioned", "Write it with a version"],
];
function Race() {
  const [scenario, setScenario] = useState<RaceScenario>("reader-writer");
  const [policy, setPolicy] = useState<Policy>("delete");
  const [delFails, setDelFails] = useState(false);
  const [order, setOrder] = useState<number[]>([]);
  const steps = raceSteps(scenario);
  const done = steps.map((_, i) => order.filter((o) => o === i).length);
  const w = replay(scenario, order, policy, delFails && policy === "delete");
  const finished = done.every((d, i) => d === steps[i].length);
  const count = countStale(scenario, policy, delFails && policy === "delete");
  const restart = (f: () => void) => (f(), setOrder([]));
  return (
    <LabFrame id="cache-strategy" title="Who comes first?" onReset={() => restart(() => (setScenario("reader-writer"), setPolicy("delete"), setDelFails(false)))}>
      <Seg named label="Who is at work?" value={scenario} options={[["reader-writer", "A reader and a writer"], ["two-writers", "Two writers"]]} onChange={(v) => restart(() => setScenario(v))} />
      <Seg named label="What does a writer do with the cache?" value={policy} options={POLICIES} onChange={(v) => restart(() => setPolicy(v))} />
      {policy === "delete" && <Seg named label="Does the DEL arrive?" value={delFails ? "lost" : "ok"} options={[["ok", "It arrives"], ["lost", "It gets lost"]]} onChange={(v) => restart(() => setDelFails(v === "lost"))} />}
      <div className="cols2">
        {steps.map((list, i) => (
          <div key={i} className="node caller">
            <header>
              <b>{list[0].actor === "A" ? "Reader A" : `Writer ${list[0].actor}`}</b>
            </header>
            <ol className="small" style={{ margin: "0 0 10px", paddingLeft: 20 }}>
              {list.map((st, j) => (
                <li key={st.label} className={j < done[i] ? "muted" : undefined}>
                  {st.label.replace(/^\w: /, "")}
                  {j < done[i] ? " (done)" : ""}
                </li>
              ))}
            </ol>
            <Btn onClick={() => setOrder([...order, i])} disabled={done[i] >= list.length}>
              Next step of {list[0].actor}
            </Btn>
          </div>
        ))}
      </div>
      <div className="cols2">
        <div className="store cache">
          <h4>Redis, the cache</h4>
          <p>{w.cache ? `price:42 = ${w.cache.value}${policy === "versioned" ? `, version ${w.cache.version}` : ""}` : "price:42 isn't there"}</p>
        </div>
        <div className="store disk">
          <h4>Database</h4>
          <p>
            price = {w.db.value}, version {w.db.version}
          </p>
        </div>
      </div>
      {w.notes.length > 0 && (
        <ol className="small" aria-live="polite" style={{ margin: 0 }}>
          {w.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ol>
      )}
      {finished && (
        <p className={`verdict ${isStale(w) ? "no" : "ok"}`} style={{ margin: 0 }}>
          {isStale(w) ? `The cache is wrong. It says ${w.cache!.value}, and the database says ${w.db.value}. All readers get the old price until its time is over.` : "All is well: the next reader gets the price from the database."}
        </p>
      )}
      <Stats
        items={[
          ["Possible orders of these steps", count.total],
          ["Orders that leave an old price", count.stale, count.stale ? "bad" : "good"],
        ]}
      />
      <Btn onClick={() => setOrder([])}>Start again</Btn>
    </LabFrame>
  );
}

export function CacheStrategyLab({ variant = "" }: { variant?: string }) {
  return variant === "race" ? <Race /> : <Strategies />;
}
