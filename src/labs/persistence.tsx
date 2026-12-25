"use client";
import { useReducer } from "react";
import { Btn, LabFrame, Log, Seg, Stats } from "@/components/ui";
import { AofLogLab, AofRepairLab, RdbFileLab, RdbRestoreLab } from "./storage";
import { usePlay } from "@/lib/usePlay";
import { aofReducer, incrBytes, initAof, type AofEntry, type Fsync } from "@/sims/aof";
import { initRdb, KEYS_PER_PAGE, pageCount, rdbReducer } from "@/sims/rdb";

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function RdbLab({ variant = "" }: { variant?: string }) {
  if (variant === "file") return <RdbFileLab />;
  if (variant === "restore") return <RdbRestoreLab />;
  return <SnapshotLab variant={variant} />;
}
function SnapshotLab({ variant }: { variant: string }) {
  const [s, go] = useReducer(rdbReducer, undefined, initRdb);
  const gap = variant === "gap";
  const keys = Object.keys(s.data);
  const c = s.child;
  const unsafe = s.dump ? keys.filter((k) => s.dump?.data[k] !== s.data[k]).length : keys.length;
  const changeTen = () => Array.from({ length: 10 }, (_, i) => go({ type: "write", key: keys[(i * 3) % keys.length] }));
  const finish = () => Array.from({ length: c ? c.pages - c.written : 0 }, () => go({ type: "tick" }));
  const status = !s.up
    ? 'The server has crashed. Press "Start the server again" to see what it can load.'
    : c
      ? `The save is running: ${c.written} of ${c.pages} pages are in the temporary file. The child process only goes on when you press "Child saves the next page" or "Finish the save".`
      : !keys.length
        ? 'The server is empty. Press "Add a key" first.'
        : !s.dump
          ? "There is no file yet. If the server crashed now, it would lose everything."
          : unsafe
            ? `The file has the old value of ${count(unsafe, "key")}, or doesn't have ${unsafe === 1 ? "it" : "them"} at all.`
            : "The file and the memory hold the same data.";
  return (
    <LabFrame id="rdb" onReset={() => go({ type: "reset" })}>
      <div className="row">
        <Btn kind="primary" onClick={() => go({ type: "bgsave" })} disabled={!s.up || !!c || !keys.length}>
          Save a snapshot (BGSAVE)
        </Btn>
        <Btn onClick={() => go({ type: "tick" })} disabled={!c}>
          Child saves the next page
        </Btn>
        <Btn onClick={finish} disabled={!c}>
          Finish the save
        </Btn>
      </div>
      <div className="row">
        <Btn onClick={() => go({ type: "add" })} disabled={!s.up || keys.length >= 32}>
          Add a key
        </Btn>
        <Btn onClick={changeTen} disabled={!s.up || !keys.length}>
          Make 10 changes
        </Btn>
        <Btn kind="danger" onClick={() => go({ type: "crash" })} disabled={!s.up}>
          Crash the server
        </Btn>
        <Btn onClick={() => go({ type: "restart" })} disabled={s.up}>
          Start the server again
        </Btn>
        {keys.length >= 32 && s.up && <span className="muted small">There is no room for more than 32 keys.</span>}
      </div>
      <p style={{ margin: 0 }} aria-live="polite">
        {status}
      </p>
      <Stats
        items={[
          ["Server", s.up ? "running" : "crashed", s.up ? undefined : "bad"],
          ["Changes since the last save", s.up ? s.dirty : "server is down", s.up && s.dirty > 0 && gap ? "bad" : undefined],
          ["Keys that a crash would lose or set back", s.up ? unsafe : "server is down", s.up && unsafe ? "bad" : undefined],
          ["In the file dump.rdb", s.dump ? count(Object.keys(s.dump.data).length, "key") : "no file yet"],
          ["Pages copied by Linux in this save", c ? `${c.copied.length} of ${c.pages}` : "no save running"],
        ]}
      />
      <div>
        <h4 style={{ fontSize: 15, marginBottom: 8 }}>{s.up ? "The server's memory, in pages of four keys. Press a key to change it" : "The memory is empty, because the server crashed"}</h4>
        <div className="pages">
          {s.up &&
            Array.from({ length: pageCount(s.data) }, (_, p) => {
              const copied = c?.copied.includes(p);
              const written = c ? p < c.written : false;
              return (
                <div key={p} className={`mem-page ${copied ? "copied" : written ? "written" : ""}`}>
                  <span className="cap">
                    page {p + 1}
                    {c ? (copied ? ", copied" : p < c.pages ? ", shared" : ", new, not in this save") : ""}
                    {written ? ", saved" : ""}
                  </span>
                  <div className="ks">
                    {keys.slice(p * KEYS_PER_PAGE, (p + 1) * KEYS_PER_PAGE).map((k) => (
                      <button key={k} type="button" onClick={() => go({ type: "write", key: k })} aria-label={`Change ${k}, now ${s.data[k]}`}>
                        {k} {s.data[k]}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
        </div>
        {c && (
          <p className="small muted" style={{ margin: "8px 0 0" }}>
            Shared: server and child use the same page. Copied: the server changed something, so there are now two versions of this page. Saved: the child has written its version to the file.
          </p>
        )}
      </div>
      {c && (
        <div className="panel">
          <h4>What the child sees: the data as it was when the save began</h4>
          <div className="chips">
            {Object.entries(c.frozen).map(([k, v]) => (
              <span key={k} className={`chip ${s.data[k] !== v ? "mem" : ""}`}>
                {k} {v}
              </span>
            ))}
          </div>
          {!!c.copied.length && (
            <p className="small muted" style={{ margin: "8px 0 0" }}>
              The coloured keys have a newer value on the server.
            </p>
          )}
        </div>
      )}
      {s.lost && (
        <p style={{ margin: 0 }} className={s.lost.length ? "verdict no" : "verdict ok"} aria-live="polite">
          {s.lost.length ? `Lost, or back to an older value: ${s.lost.join(", ")}.` : "Nothing was lost."}
        </p>
      )}
      <Log entries={s.log} />
    </LabFrame>
  );
}

const Entries = ({ list, n = 14 }: { list: AofEntry[]; n?: number }) => (
  <div className="chips">
    {list.length > n && <span className="muted small">{list.length - n} older ones, then</span>}
    {list.slice(-n).map((e) => (
      <span key={e.id} className="chip">
        #{e.id} {e.cmd}
      </span>
    ))}
    {!list.length && <span className="muted small">empty</span>}
  </div>
);
const sec = (t: number) => `${(t / 1000).toFixed(1)} s`;
const FSYNC: [Fsync, string][] = [["always", "always: before every answer"], ["everysec", "everysec: once a second"], ["no", "no: Redis never asks, Linux decides"]];
const KEY = "hits";
export function AofLab({ variant = "" }: { variant?: string }) {
  if (variant === "log") return <AofLogLab />;
  if (variant === "repair") return <AofRepairLab />;
  return <DurableLab variant={variant} />;
}
function DurableLab({ variant }: { variant: string }) {
  const [s, go] = useReducer(aofReducer, "everysec" as Fsync, initAof);
  const [play, setPlay] = usePlay(() => go({ type: "tick" }), 250);
  const rewrite = variant === "rewrite";
  const full = s.nextId - 1 > 500;
  const files = [`base.${s.base.seq}`, ...Array.from({ length: s.incrSeq - s.incrFrom + 1 }, (_, i) => `incr.${s.incrFrom + i}`)].join(" + ");
  const lost = s.outcome?.lostAcked ?? 0;
  const never = s.outcome?.lostUnacked ?? 0;
  return (
    <LabFrame id="aof" onReset={() => (setPlay(false), go({ type: "reset" }))}>
      <div className="side">
        <p style={{ margin: "0 0 8px" }}>When does Redis ask Linux to put the log on the disk? (the setting appendfsync)</p>
        <Seg label="The setting appendfsync" value={s.policy} options={FSYNC} onChange={(policy) => go({ type: "policy", policy })} />
      </div>
      <div className="row">
        <Btn kind="primary" onClick={() => go({ type: "write", key: KEY })} disabled={!s.up}>
          Add 1 (INCR hits)
        </Btn>
        {rewrite && (
          <>
            <Btn onClick={() => Array.from({ length: 20 }, () => go({ type: "write", key: KEY }))} disabled={!s.up || full}>
              Add 1, twenty times
            </Btn>
            <Btn onClick={() => go({ type: "rewrite" })} disabled={!s.up || !!s.rewrite}>
              Start a rewrite (BGREWRITEAOF)
            </Btn>
          </>
        )}
        {rewrite && full && <span className="muted small">That is enough. The lab stops at about 500 commands.</span>}
      </div>
      <div className="row">
        <Btn onClick={() => go({ type: "tick" })}>Let 0.1 s pass</Btn>
        <Btn onClick={() => Array.from({ length: 10 }, () => go({ type: "tick" }))}>Let 1 s pass</Btn>
        <Btn onClick={() => setPlay(!play)}>{play ? "Stop the clock" : "Let the clock run"}</Btn>
        <span className="muted small">{play ? "The clock runs at less than half of the real speed." : "The clock stands still until you press one of these."}</span>
      </div>
      <div className="row">
        <Btn kind="danger" onClick={() => go({ type: "kill" })} disabled={!s.up}>
          Kill the Redis process
        </Btn>
        <Btn kind="danger" onClick={() => go({ type: "power" })} disabled={!s.up}>
          Cut the power
        </Btn>
        <Btn onClick={() => go({ type: "restart" })} disabled={s.up}>
          Start Redis again
        </Btn>
        {!s.up && <span className="muted small">Redis isn&apos;t running now, so it can&apos;t take commands.</span>}
      </div>
      <div className="cols3">
        <div className={`store buf ${s.up ? "" : "off"}`}>
          <h4>1. Buffer of Redis</h4>
          <p>Redis has run these commands, but the client has no answer yet. Lost if the process is killed.</p>
          <Entries list={s.buffer} />
        </div>
        <div className="store cache">
          <h4>2. Page cache of Linux</h4>
          <p>After write(). The client has its answer. Safe if only Redis is killed, but lost in a power cut.</p>
          <Entries list={s.cache} />
        </div>
        <div className="store disk">
          <h4>3. Disk</h4>
          <p>After fsync(). Safe in both cases.</p>
          {rewrite && (
            <p className="mono" style={{ color: "var(--ink)" }}>
              base.{s.base.seq}: {Object.entries(s.base.data).map(([k, v]) => `${k}=${v}`).join(" ") || "no data"}
            </p>
          )}
          <Entries list={s.disk} />
        </div>
      </div>
      <Stats
        items={[
          ["Time", sec(s.time)],
          ["Value of hits in memory", s.up ? (s.data[KEY] ?? 0) : "gone", s.up ? undefined : "bad"],
          ["fsync calls until now", s.fsyncs],
          [rewrite ? "Commands in the incr files" : "Size of the log", `${incrBytes(s)} bytes`],
          ...(rewrite ? ([["Files that Redis needs now", files]] as [string, string][]) : []),
        ]}
      />
      {s.rewrite && (
        <p style={{ margin: 0 }}>
          A child process is writing the new base file. It needs {sec(s.rewrite.left * 100)} more on the clock above. New commands already go to incr.{s.incrSeq}.
        </p>
      )}
      {s.outcome && (
        <p style={{ margin: 0 }} className={`verdict ${lost ? "no" : "ok"}`} aria-live="polite">
          {lost ? `${count(lost, "confirmed change")} lost. The client had already got an answer, so it thinks that ${lost === 1 ? "this change was" : "these changes were"} saved.` : "No confirmed change was lost."}
          {never ? ` ${count(never, "change")} that the client had no answer for ${never === 1 ? "is" : "are"} gone too. That client knows that something went wrong.` : ""}
          {s.outcome.back ? ` hits was ${s.outcome.before[KEY] ?? 0} before the crash and is ${s.data[KEY] ?? 0} now.` : ""}
        </p>
      )}
      <Log entries={s.log} unit={sec} />
    </LabFrame>
  );
}
