"use client";
import { useState } from "react";
import { Btn, LabFrame, Pick, Stats } from "@/components/ui";
import { usePlay } from "@/lib/usePlay";
import { advance, busyWithJob, initLine, JOBS, send, type JobId } from "@/sims/waitline";

const NAMES: [JobId, string][] = [
  ["keys", "Look through a million keys: KEYS"],
  ["scan", "Look through a million keys: SCAN in 1,000 steps"],
  ["del", "Delete a set with a million members: DEL"],
  ["unlink", "Delete a set with a million members: UNLINK"],
  ["script", "One script for a million keys"],
  ["scripts", "1,000 scripts for 1,000 keys each"],
];
const ms = (x: number) => (x < 1 ? `${x.toFixed(2)} ms` : x < 10 ? `${x.toFixed(1)} ms` : `${Math.round(x).toLocaleString("en-US")} ms`);

/** Commands in a line in front of the main thread, and one long job among them. */
export function WaitLineLab() {
  const [id, setId] = useState<JobId>("keys");
  const [s, setS] = useState(initLine);
  const [play, setPlay] = usePlay(() => setS((x) => advance(x, 10)), 250);
  const job = busyWithJob(s);
  const bg = Math.max(0, s.bgEnd - s.t);
  const run = s.run?.job ? JOBS[s.run.job] : null;
  return (
    <LabFrame id="event-loop" title="A long job in the line" onReset={() => (setPlay(false), setId("keys"), setS(initLine()))}>
      <Pick size="grow" label="The long job" value={NAMES.find(([k]) => k === id)![1]} options={NAMES.map(([, t]) => t)} onChange={(t) => setId(NAMES.find(([, x]) => x === t)![0])} />
      <div className="row">
        <Btn kind="primary" onClick={() => setS(send(s, id))} disabled={job || bg > 0}>
          Send the long job
        </Btn>
        <Btn onClick={() => setS(advance(s, 10))}>10 ms later</Btn>
        <Btn onClick={() => setS(advance(s, 100))}>100 ms later</Btn>
        <Btn onClick={() => setPlay(!play)}>{play ? "Pause" : "Play"}</Btn>
      </div>
      <div className="cols3">
        <div className="store buf">
          <h4>Waiting: {s.queue.length}</h4>
          <div className="chips">
            {s.queue.slice(0, 8).map((q, i) => (
              <span key={i} className="chip">
                {q.job ? "long job" : `GET, ${q.who}`}
              </span>
            ))}
            {s.queue.length > 8 && <span className="small">and {s.queue.length - 8} more</span>}
            {!s.queue.length && <span className="small muted">nobody</span>}
          </div>
        </div>
        <div className="store cache">
          <h4>Main thread</h4>
          <div className="chips">{run ? <span className="chip bad">{run.cmd}</span> : <span className="small muted">free, waits for the next command</span>}</div>
          {s.run?.job && <p className="small" style={{ margin: "8px 0 0" }}>{ms(s.run.end - s.t)} left</p>}
          {job && JOBS[s.job!.id].pieces > 1 && <p className="small" style={{ margin: "8px 0 0" }}>Step {(1001 - s.left).toLocaleString("en-US")} of 1,000. In between, the others get their turn.</p>}
        </div>
        <div className="store disk">
          <h4>Background thread</h4>
          <div className="chips">{bg > 0 ? <span className="chip">frees the memory, {ms(bg)} left</span> : <span className="small muted">nothing to do</span>}</div>
        </div>
      </div>
      <Stats
        items={[
          ["Clock", `${s.t.toLocaleString("en-US")} ms`],
          ["GET commands answered", s.answered],
          ["Longest GET", s.answered ? ms(s.worst) : "none yet", s.worst > 5 ? "bad" : s.answered ? "good" : undefined],
          ["GET commands over 5 ms", s.slow, s.slow ? "bad" : undefined],
          ["State of the long job", !s.job ? "not sent" : job ? "running" : `done after ${ms(s.job.end! - s.job.start)}`],
        ]}
      />
      <div className="chips" role="group" aria-label="The last answers">
        {s.last.map((l, i) => (
          <span key={i} className={`chip ${l.ms > 5 ? "bad" : ""}`}>
            {l.who}: {ms(l.ms)}
          </span>
        ))}
      </div>
    </LabFrame>
  );
}
