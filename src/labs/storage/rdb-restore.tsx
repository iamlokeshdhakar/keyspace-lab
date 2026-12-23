"use client";
import { useReducer } from "react";
import { Btn, LabFrame, Stats } from "@/components/ui";
import { BACKUP, restore, RESTORE_START, type RestoreAction, type RestoreState } from "@/sims/restore";

const act = (s: RestoreState, a: RestoreAction | "reset") => (a === "reset" ? RESTORE_START : restore(s, a));

/** Stop, copy and start in the right order, or lose the backup in the folder. */
export function RdbRestoreLab() {
  const [s, go] = useReducer(act, RESTORE_START);
  return (
    <LabFrame id="rdb" title="Bring back the backup" onReset={() => go("reset")}>
      <p style={{ margin: 0 }}>The backup has {BACKUP} keys. Your task: get them into the memory of the running server.</p>
      <Stats
        items={[
          ["Server", s.up ? "running" : "stopped"],
          ["Keys in memory", s.up ? s.memory : "server is down", s.up && s.memory === BACKUP ? "good" : undefined],
          ["Keys in dump.rdb, in the folder of Redis", s.dump],
          ["Keys in the backup", BACKUP],
          ["Setting appendonly", s.aof ? "yes" : "no"],
        ]}
      />
      <div className="row">
        <Btn onClick={() => go("stop")} disabled={!s.up}>
          Stop Redis (SHUTDOWN)
        </Btn>
        <Btn onClick={() => go("nosave")} disabled={!s.up}>
          Stop without saving (SHUTDOWN NOSAVE)
        </Btn>
        <Btn onClick={() => go("copy")}>Copy the backup into the folder</Btn>
        <Btn onClick={() => go("start")} disabled={s.up}>
          Start Redis
        </Btn>
        <Btn onClick={() => go("aof")}>Change appendonly to {s.aof ? "no" : "yes"}</Btn>
      </div>
      <p style={{ margin: 0 }} className={s.up && s.memory === BACKUP ? "verdict ok" : ""} aria-live="polite">
        {s.text}
      </p>
    </LabFrame>
  );
}
