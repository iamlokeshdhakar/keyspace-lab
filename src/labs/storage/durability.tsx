"use client";
import { useReducer, useState } from "react";
import { Btn, LabFrame, Range, Seg, Stats } from "@/components/ui";
import { backup, BACKUP_INIT, files, type BackupAction, type BackupState } from "@/sims/backup";
import { DUR_DEFAULTS, evaluateAll, fmtSec, OPTIONS, STORIES, storyInput, type DurInput } from "@/sims/durability";

const LOSS: [number, string][] = [[0, "Nothing"], [2, "2 seconds"], [60, "1 minute"], [600, "10 minutes"], [3600, "1 hour"]];

/** Four kinds of data, two wishes, and what each way of saving can do. */
function ChooserLab() {
  const [story, setStory] = useState(0);
  const [x, setX] = useState<DurInput>(DUR_DEFAULTS);
  const set = <K extends keyof DurInput>(k: K) => (v: DurInput[K]) => setX({ ...x, [k]: v });
  const rows = evaluateAll(x);
  const ok = rows.filter((r) => !r.fails.length);
  const name = (o: string) => OPTIONS.find(([k]) => k === o)![1];
  const short = (v: number) => (v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString("en-US"));
  return (
    <LabFrame id="durability" onReset={() => (setStory(0), setX(DUR_DEFAULTS))}>
      <Seg named label="What do you store?" value={String(story)} options={STORIES.map(([t], i) => [String(i), t] as const)} onChange={(v) => (setStory(Number(v)), setX(storyInput(Number(v))))} />
      <p style={{ margin: 0 }}>{STORIES[story][1]}</p>
      <div className="row end">
        <Seg named label="A crash may cost" value={String(x.maxLossSec)} options={LOSS.map(([s, t]) => [String(s), t] as const)} onChange={(v) => set("maxLossSec")(Number(v))} />
        <Seg named label="What goes wrong?" value={x.failure} options={[["process", "Only Redis stops"], ["machine", "The power is cut"]]} onChange={set("failure")} />
      </div>
      <div className="row end">
        <Range label="Data in memory" value={x.datasetGb} min={1} max={150} unit=" GB" onChange={set("datasetGb")} />
        <Range label="Changes in a second" value={x.writesPerSec} min={0} max={100000} step={500} onChange={set("writesPerSec")} />
        <Range label="Redis must be back within" value={x.maxRestartSec} min={30} max={1800} step={30} unit=" s" onChange={set("maxRestartSec")} />
        <Range label="Time between snapshots" value={x.saveEveryMin} min={1} max={60} unit=" min" onChange={set("saveEveryMin")} />
      </div>
      <details className="panel">
        <summary style={{ minHeight: 44, lineHeight: "44px", cursor: "pointer" }}>How quick is your computer?</summary>
        <div className="row end" style={{ marginTop: 10 }}>
          <Range label="File size, compared with memory" value={x.rdbRatio} min={0.1} max={1} step={0.05} onChange={set("rdbRatio")} />
          <Range label="Writing a snapshot" value={x.diskMBps} min={10} max={500} step={10} unit=" MB/s" onChange={set("diskMBps")} />
          <Range label="Loading a snapshot" value={x.loadMBps} min={10} max={500} step={10} unit=" MB/s" onChange={set("loadMBps")} />
          <Range label="Commands of the log" value={x.replayPerSec} min={50000} max={2000000} step={50000} unit="/s" onChange={set("replayPerSec")} />
          <Range label="Size of one change in the log" value={x.cmdBytes} min={20} max={2000} step={10} unit=" B" onChange={set("cmdBytes")} />
          <Range label="Stop at each fork, for one GB" value={x.forkMsPerGb} min={5} max={300} step={5} unit=" ms" onChange={set("forkMsPerGb")} />
        </div>
      </details>
      <div className="scroll" tabIndex={0} role="group" aria-label="The six ways of saving">
        <table>
          <thead>
            <tr>
              <th>Way of saving</th>
              <th>A crash can lose</th>
              <th>Start takes</th>
              <th>Written in an hour</th>
              <th>Fits?</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.option}>
                <td>{name(r.option)}</td>
                <td>{fmtSec(r.lossSec)}</td>
                <td>{r.option === "none" ? "no time, but empty" : fmtSec(r.restartSec)}</td>
                <td>{r.diskGbPerHour ? `${short(r.diskGbPerHour)} GB` : "nothing"}</td>
                <td className={r.fails.length ? "is-bad" : "is-good"}>{r.fails.length ? `No: ${r.fails.join(", and it ")}` : "Yes"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={{ margin: 0 }} aria-live="polite">
        {ok.length
          ? `${ok.length} of 6 ways ${ok.length === 1 ? "fits" : "fit"}: ${ok.map((r) => name(r.option)).join("; ")}.`
          : "No way of saving can do both. Accept more loss or a longer start, or keep a second server with a copy that can take over at once."}
      </p>
      <Stats items={[["Redis stands still at each fork for about", `${Math.round(x.datasetGb * x.forkMsPerGb)} ms`, x.datasetGb * x.forkMsPerGb > 500 ? "bad" : undefined], ["Extra memory during a save, at most about", `${short(rows[1].cowGb)} GB`]]} />
    </LabFrame>
  );
}

const act = (s: BackupState, a: BackupAction | "reset") => (a === "reset" ? BACKUP_INIT : backup(s, a));
/** One backup with the BACKUP commands, from the start to the copy. */
function BackupLab() {
  const [s, go] = useReducer(act, BACKUP_INIT);
  const list = files(s);
  return (
    <LabFrame id="durability" title="A backup while Redis works" onReset={() => go("reset")}>
      <div className="row">
        <Btn onClick={() => go("start")}>BACKUP START</Btn>
        <Btn onClick={() => go("ready")} disabled={s.step !== "snapshotting"}>
          Wait until the base file is ready
        </Btn>
        <Btn onClick={() => go("seal")}>BACKUP SEAL</Btn>
        <Btn onClick={() => go("copy")}>Copy the files to another computer</Btn>
        <Btn onClick={() => go("cleanup")}>BACKUP CLEANUP</Btn>
      </div>
      <div className="row">
        <Btn onClick={() => go("write")}>Clients add 100 keys</Btn>
      </div>
      <p style={{ margin: 0 }} className={/error/.test(s.text) ? "verdict no" : ""} aria-live="polite">
        {s.text}
      </p>
      <Stats
        items={[
          ["Answer of BACKUP STATUS", s.step],
          ["Keys on the server", s.keys.toLocaleString("en-US")],
          ["Keys in the finished backup", s.step === "sealed" ? s.sealed.toLocaleString("en-US") : "not finished"],
          ["Keys in your copy", s.copy === null ? "no copy" : s.copy.toLocaleString("en-US"), s.copy === null ? undefined : "good"],
        ]}
      />
      <div>
        <h4 style={{ margin: "0 0 6px" }}>Files that BACKUP LIST shows</h4>
        <pre className="log-file" tabIndex={0} aria-label="Files of the backup">
          {list.length ? list.join("\n") : "(none)"}
        </pre>
      </div>
    </LabFrame>
  );
}

export function DurabilityLab({ variant = "" }: { variant?: string }) {
  return variant === "backup" ? <BackupLab /> : <ChooserLab />;
}
