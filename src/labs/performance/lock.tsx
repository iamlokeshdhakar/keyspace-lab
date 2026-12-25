"use client";
import { useReducer } from "react";
import { Btn, LabFrame, Log, Range, Seg, Stats } from "@/components/ui";
import { believes, holding, initLock, liveKey, lockReducer, quorum, type LockAction, type LockState, type LockVariant, type Who } from "@/sims/lock";

const sec = (ms: number) => `${(ms / 1000).toFixed(ms % 1000 ? 2 : 0)} s`;
const VARIANTS: LockVariant[] = ["basic", "fencing", "redlock"];
const TITLE: Record<LockVariant, string> = { basic: "One lock, two workers", fencing: "Numbers that only go up", redlock: "Five servers decide" };

function Worker({ s, who, go }: { s: LockState; who: Who; go: (a: LockAction) => void }) {
  const c = s.clients[who];
  const held = holding(s, who);
  const status = !c.token ? "I have no lock" : c.paused ? `I have the lock ${c.token} (but it stands still)` : s.t < c.validUntil ? `I have the lock ${c.token} for ${sec(c.validUntil - s.t)} more` : `My time for ${c.token} is over`;
  const really = held >= quorum(s) ? "It has the lock" : c.token ? "It doesn't have the lock any more" : "It has no lock";
  return (
    <div className={`node caller ${c.paused ? "down" : ""}`}>
      <header>
        <b>Worker {who}</b>
        <span className={`tag ${c.paused ? "bad" : "ok"}`}>{c.paused ? "stands still" : "works"}</span>
      </header>
      <dl>
        <dt>It thinks</dt>
        <dd>{status}</dd>
        <dt>Really</dt>
        <dd>
          {really}
          {s.nodes.length > 1 ? `: ${held} of ${s.nodes.length} servers` : ""}
        </dd>
        {s.variant === "fencing" && (
          <>
            <dt>Its number</dt>
            <dd>{c.fence ?? "none"}</dd>
          </>
        )}
      </dl>
      <div className="row">
        <Btn kind="primary" onClick={() => go({ type: "acquire", who })} disabled={c.paused || believes(s, who)}>
          {who}: take the lock
        </Btn>
        <Btn onClick={() => go({ type: "write", who })} disabled={c.paused || !c.token}>
          {who}: write
        </Btn>
        <Btn onClick={() => go({ type: "extend", who })} disabled={c.paused || !c.token}>
          {who}: more time
        </Btn>
        <Btn onClick={() => go({ type: "release", who })} disabled={c.paused || !c.token}>
          {who}: give it back
        </Btn>
        <Btn kind={c.paused ? "" : "danger"} onClick={() => go({ type: "pause", who, on: !c.paused })}>
          {c.paused ? `${who}: go on` : `${who}: stand still`}
        </Btn>
      </div>
    </div>
  );
}

export function LockLab({ variant = "" }: { variant?: string }) {
  const v: LockVariant = (VARIANTS as string[]).includes(variant) ? (variant as LockVariant) : "basic";
  const [s, go] = useReducer(lockReducer, v, initLock);
  const multi = s.variant === "redlock";
  return (
    <LabFrame id="lock" title={TITLE[v]} onReset={() => go({ type: "reset" })}>
      <Range label="The lock ends after" value={s.ttl / 1000} min={2} max={30} unit=" s" onChange={(x) => go({ type: "ttl", ms: x * 1000 })} />
      {!multi && <Seg named label="How do they give it back?" value={s.release} options={[["del", "With DEL"], ["delex", "With DELEX and IFEQ"]]} onChange={(release) => go({ type: "mode", release })} />}
      {s.variant === "fencing" && <Seg named label="What does the storage do?" value={s.checkTokens ? "on" : "off"} options={[["on", "It checks the number"], ["off", "It takes everything"]]} onChange={(x) => go({ type: "checkTokens", on: x === "on" })} />}
      {multi && <Seg named label="After a restart, a server" value={s.delayedRestart ? "delayed" : "now"} options={[["now", "Comes back at once"], ["delayed", "Waits until old locks are over"]]} onChange={(x) => go({ type: "delayedRestart", on: x === "delayed" })} />}
      <div className="row">
        <Btn onClick={() => go({ type: "tick", ms: 1000 })}>Wait 1 second</Btn>
        <Btn onClick={() => go({ type: "tick", ms: 5000 })}>Wait 5 seconds</Btn>
      </div>
      <div className="cols2">
        <Worker s={s} who="A" go={go} />
        <Worker s={s} who="B" go={go} />
      </div>
      <div className={multi ? "cols3" : ""}>
        {s.nodes.map((n, i) => {
          const k = liveKey(s, n);
          return (
            <div key={i} className={`node ${n.up ? "" : "down"}`}>
              <header>
                <b>{multi ? `Server ${i + 1}` : "Redis"}</b>
                <span className={`tag ${n.up ? "ok" : "bad"}`}>{n.up ? "answers" : "away"}</span>
              </header>
              <dl>
                <dt>lock</dt>
                <dd>{k ? `${k.token}, for ${sec(k.expiresAt - (s.t + n.skew))} more` : "(nil)"}</dd>
                {n.skew > 0 && (
                  <>
                    <dt>Clock</dt>
                    <dd>{sec(n.skew)} ahead</dd>
                  </>
                )}
              </dl>
              {multi && (
                <div className="row">
                  <Btn aria-label={`${n.up ? "Cut off" : "Connect"} server ${i + 1}`} onClick={() => go({ type: "node", i, op: n.up ? "stop" : "start" })}>
                    {n.up ? "Cut off" : "Connect"}
                  </Btn>
                  <Btn aria-label={`Clock of server ${i + 1} jumps`} onClick={() => go({ type: "node", i, op: "jump" })} disabled={!n.up}>
                    Clock jumps
                  </Btn>
                  <Btn kind="danger" aria-label={`Restart server ${i + 1}`} onClick={() => go({ type: "node", i, op: "restart" })} disabled={!n.up}>
                    Restart
                  </Btn>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="store disk">
        <h4>The storage that the lock protects</h4>
        <p>
          It has: {s.storage.value}
          {s.variant === "fencing" ? `. Highest number so far: ${s.storage.maxFence || "none"}` : ""}
        </p>
        <div className="chips">
          {s.storage.writes.map((w, i) => (
            <span key={i} className={`chip ${!w.ok ? "" : w.safe ? "ok" : "bad"}`}>
              {w.by}
              {w.fence !== null ? `, number ${w.fence}` : ""}: {w.ok ? (w.safe ? "written" : "written without the lock") : "refused"}
            </span>
          ))}
        </div>
      </div>
      <Stats
        items={[
          ["Time", sec(s.t)],
          ["Times that the lock failed", s.violations, s.violations ? "bad" : "good"],
          ...(multi ? ([["Servers needed", `${quorum(s)} of ${s.nodes.length}`]] as [string, string][]) : []),
        ]}
      />
      <Log entries={s.log} unit={sec} />
    </LabFrame>
  );
}
