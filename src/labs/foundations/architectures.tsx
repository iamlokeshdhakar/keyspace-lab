"use client";
import { useReducer, useState } from "react";
import { Btn, LabFrame, Range, Seg, Stats } from "@/components/ui";
import { flowReducer, flowStart, priceAt, runArch, WINDOW, type ArchEvent, type ArchMode, type ArchParams, type Place } from "@/sims/arch";
import { plural } from "@/lib/words";

const START: ArchParams = { requests: 400, readPct: 90, keys: 50, skew: 0.5, redisMs: 0.5, pgReadMs: 8, pgWriteMs: 10, ttl: 60, event: "none", outsidePct: 0, unsaved: 20 };
const MODES: [ArchMode, string][] = [["pg", "PostgreSQL only"], ["cache", "PostgreSQL with Redis as a cache"], ["primary", "Redis only"]];
const EVENTS: [ArchEvent, string][] = [["redis-restart", "Redis restarts"], ["redis-down", "Redis stops"], ["pg-down", "PostgreSQL stops"]];
const NODE: Record<Place, [string, string]> = { app: ["Your program", "app"], redis: ["Redis", ""], pg: ["PostgreSQL", ""] };

export function ArchLab({ variant = "" }: { variant?: string }) {
  return variant === "flow" ? <Flow /> : <Load failure={variant === "failure"} />;
}

/** One request at a time, hop by hop. */
function Flow() {
  const [s, go] = useReducer(flowReducer, "cache" as ArchMode, flowStart);
  const cur = s.legs[s.at];
  const busy = s.at < s.legs.length - 1;
  const places: Place[] = s.mode === "pg" ? ["app", "pg"] : s.mode === "primary" ? ["app", "redis"] : ["app", "redis", "pg"];
  return (
    <LabFrame id="architectures" title="One request at a time" onReset={() => go({ type: "mode", mode: s.mode })}>
      <Seg label="Design" value={s.mode} options={MODES} onChange={(mode) => go({ type: "mode", mode })} />
      <div className="row">
        <Btn onClick={() => go({ type: "read" })} disabled={busy}>
          Read product 7
        </Btn>
        <Btn onClick={() => go({ type: "write" })} disabled={busy}>
          Raise its price
        </Btn>
        {s.mode === "cache" && (
          <>
            <Btn onClick={() => go({ type: "expire" })} disabled={busy || s.redis === null}>
              Wait until the copy expires
            </Btn>
            <Btn onClick={() => go({ type: "outside" })} disabled={busy}>
              Another program changes the price
            </Btn>
          </>
        )}
      </div>
      <div className={places.length === 3 ? "cols3" : "cols2"}>
        {places.map((p) => (
          <div key={p} className={`node ${NODE[p][1]}`} style={p === "pg" ? { borderTopColor: "var(--persist)" } : undefined}>
            <header>
              <b>{NODE[p][0]}</b>
              <span className="small muted">{cur?.from === p ? "sends" : cur?.to === p ? "receives" : ""}</span>
            </header>
            <span className="mono small">{p === "app" ? (s.request || "waiting for a request") : `product:7 = ${priceAt(s, p) ?? "nothing"}`}</span>
          </div>
        ))}
      </div>
      <ol className="log" aria-live="polite" style={{ maxHeight: "none" }}>
        {s.legs.slice(0, s.at + 1).map((l, i) => (
          <li key={i}>
            <span className="at" style={{ minWidth: 224 }}>
              {i + 1}. {NODE[l.from][0]} → {NODE[l.to][0]}
            </span>
            <span>
              <span className="mono small">{l.payload}</span>
              <br />
              <span className="muted">{l.text}</span>
            </span>
          </li>
        ))}
      </ol>
      {busy ? (
        <div>
          <Btn kind="primary" onClick={() => go({ type: "next" })}>
            Next step
          </Btn>
        </div>
      ) : (
        <p style={{ margin: 0 }}>
          <strong>{s.answer || "Press Read product 7 to send the first request."}</strong>
        </p>
      )}
      <p className="small muted" style={{ margin: 0 }}>
        The boxes show what each server has at this step.
      </p>
    </LabFrame>
  );
}

function Load({ failure }: { failure: boolean }) {
  const first: ArchParams = failure ? { ...START, event: "redis-restart" } : START;
  const [p, setP] = useState(first);
  const [mode, setMode] = useState<ArchMode>("cache");
  const [shown, setShown] = useState(8);
  const set = (k: keyof ArchParams) => (v: number) => setP({ ...p, [k]: v });
  const res = MODES.map(([m]) => runArch(m, p));
  const cur = res[MODES.findIndex((m) => m[0] === mode)];
  const peak = Math.max(WINDOW, ...cur.pgLoad);
  const bars = (label: string, pickValue: (i: number) => number, text: (i: number) => string) => {
    const max = Math.max(...MODES.map((_, i) => pickValue(i)), 0.001);
    return (
      <div>
        <h4 style={{ marginBottom: 8 }}>{label}</h4>
        <div className="bars">
          {MODES.map(([m, name], i) => (
            <div key={m} className="bar">
              <span>{name}</span>
              <span className="t">
                <i style={{ width: `${(pickValue(i) / max) * 100}%`, background: m === mode ? "var(--accent)" : "var(--line-strong)" }} />
              </span>
              <span className="v">{text(i)}</span>
            </div>
          ))}
        </div>
      </div>
    );
  };
  const half = cur.pgLoad.length / 2;
  const before = cur.pgLoad.slice(0, half).slice(-5);
  const next = cur.pgLoad.slice(half, half + 5);
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  return (
    <LabFrame id="architectures" title={failure ? "When something stops" : undefined} onReset={() => (setP(first), setMode("cache"), setShown(8))}>
      {failure && <Seg label="What happens halfway" value={p.event ?? "none"} options={EVENTS} onChange={(event) => setP({ ...p, event })} />}
      <div className="row">
        <Range label="Reads" value={p.readPct} min={0} max={100} step={5} unit="%" onChange={set("readPct")} />
        <Range label="Different products" value={p.keys} min={1} max={500} onChange={set("keys")} />
        <Range label="Popular products get more visits (0 to 1)" value={p.skew} min={0} max={1} step={0.1} onChange={set("skew")} />
        <Range label="A copy lives for (requests)" value={p.ttl} min={1} max={400} onChange={set("ttl")} />
      </div>
      <div className="row">
        <Range label="One trip to Redis" value={p.redisMs} min={0.1} max={5} step={0.1} unit=" ms" onChange={set("redisMs")} />
        <Range label="One read in PostgreSQL" value={p.pgReadMs} min={0.1} max={50} step={0.1} unit=" ms" onChange={set("pgReadMs")} />
        <Range label="One change in PostgreSQL" value={p.pgWriteMs} min={0.5} max={50} step={0.5} unit=" ms" onChange={set("pgWriteMs")} />
        {failure && p.event === "redis-restart" ? (
          <Range label="Requests not yet saved to disk" value={p.unsaved ?? 0} min={0} max={200} step={10} onChange={set("unsaved")} />
        ) : (
          <Range label="Price changes by another program" value={p.outsidePct ?? 0} min={0} max={100} step={10} unit="%" onChange={set("outsidePct")} />
        )}
      </div>
      <div className="cols2">
        {bars("Average time for one answer", (i) => res[i].avgMs, (i) => `${res[i].avgMs.toFixed(2)} ms`)}
        {bars(`Work for PostgreSQL: queries for ${p.requests} requests`, (i) => res[i].pgQueries, (i) => String(res[i].pgQueries))}
      </div>
      {failure && (
        <div className="scroll" tabIndex={0} role="region" aria-label="Consequences of the failure">
          <table>
            <thead>
              <tr>
                <th>Design</th>
                <th>Requests that failed</th>
                <th>Confirmed changes that are lost</th>
                <th>Data left</th>
              </tr>
            </thead>
            <tbody>
              {MODES.map(([m, name], i) => (
                <tr key={m}>
                  <td>{name}</td>
                  <td>{res[i].failed}</td>
                  <td>{res[i].lost}</td>
                  <td>{m === "primary" ? (p.event === "redis-restart" ? "What was already saved to disk" : p.event === "redis-down" ? "Can't be read until Redis is back" : "Everything") : p.event === "pg-down" ? (m === "pg" ? "Can't be read until PostgreSQL is back" : "The copies in Redis, until they expire") : "Everything, in PostgreSQL"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h4 style={{ margin: 0 }}>Look at one design more closely</h4>
      <Seg label="Design to look at" value={mode} options={MODES} onChange={setMode} />
      <div>
        <h4 style={{ marginBottom: 8 }}>Work for PostgreSQL over time: queries in every {WINDOW} requests</h4>
        <div className="wave" style={{ height: 96 }} role="img" aria-label={`From ${Math.min(...cur.pgLoad)} to ${plural(Math.max(...cur.pgLoad), "query", "queries")} in every ${WINDOW} requests`}>
          {cur.pgLoad.map((n, i) => (
            <i key={i} style={{ height: `${(n / peak) * 100}%`, background: failure && i >= half ? "var(--fail)" : "var(--persist)" }} />
          ))}
        </div>
        {failure && (
          <p className="small muted" style={{ margin: "8px 0 0" }} aria-live="polite">
            Before the server stopped, 50 requests caused {plural(sum(before), "query", "queries")} in PostgreSQL. After it, 50 requests caused {sum(next)}.
          </p>
        )}
      </div>
      <Stats
        items={[
          ["Reads answered by the cache", cur.hitRate === null ? "no cache" : `${(cur.hitRate * 100).toFixed(0)}%`],
          ["Commands sent to Redis", cur.redisOps],
          ["PostgreSQL queries", cur.pgQueries],
          ["99 of 100 answers are faster than", `${cur.p99Ms.toFixed(1)} ms`],
          ["Answers with an old price", cur.stale, cur.stale ? "bad" : undefined],
        ]}
      />
      <div className="scroll" tabIndex={0} role="region" aria-label={failure ? "Requests around the failure" : "Every request"}>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Request</th>
              <th>What your program asks for, in order</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            {cur.steps.slice(failure ? p.requests / 2 - 2 : 0, (failure ? p.requests / 2 - 2 : 0) + shown).map((s) => (
              <tr key={s.id}>
                <td>{s.id}</td>
                <td>
                  {s.op} <span className="mono small">{s.key}</span>
                </td>
                <td className="mono small">
                  {s.path.join(" → ")} {s.hit !== null && s.outcome !== "failed" && <span className={`tag ${s.hit ? "ok" : "bad"}`}>{s.hit ? "hit" : "miss"}</span>} {s.outcome !== "ok" && <span className="tag bad">{s.outcome === "stale" ? "old price" : s.outcome}</span>}
                </td>
                <td>{s.outcome === "failed" ? "no answer" : `${s.ms.toFixed(1)} ms`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown < 60 && (
        <div>
          <Btn onClick={() => setShown(shown + 20)}>Show 20 more requests</Btn>
        </div>
      )}
    </LabFrame>
  );
}
