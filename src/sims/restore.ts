/** Bringing back a backup: which file a stop writes and which one a start reads (finishShutdown and loadDataFromDisk in server.c). */
export interface RestoreState {
  up: boolean;
  /** Keys in memory, in dump.rdb and in the backup. */
  memory: number;
  dump: number;
  aof: boolean;
  text: string;
}
export const BACKUP = 500;
export const RESTORE_START: RestoreState = { up: true, memory: 0, dump: 0, aof: false, text: "At night, a program deleted all keys. Redis has already saved the empty memory to dump.rdb. But there is a backup from yesterday." };
export type RestoreAction = "stop" | "nosave" | "copy" | "start" | "aof";
export function restore(s: RestoreState, a: RestoreAction): RestoreState {
  switch (a) {
    case "aof":
      return { ...s, aof: !s.aof, text: `The settings file now says appendonly ${s.aof ? "no" : "yes"}. This counts at the next start.` };
    case "copy":
      return { ...s, dump: BACKUP, text: `You copied the backup into the folder. dump.rdb has ${BACKUP} keys now.${s.up ? " Redis is running and doesn't notice this." : ""}` };
    case "nosave":
      return { ...s, up: false, memory: 0, text: "Redis stopped without saving. It didn't touch dump.rdb." };
    case "stop":
      return { ...s, up: false, memory: 0, dump: s.memory, text: `Redis saved its memory before it stopped. So it wrote ${s.memory} keys to dump.rdb${s.dump > s.memory ? ", over the file that was there" : ""}.` };
    case "start":
      return s.aof
        ? { ...s, up: true, memory: 0, text: "Redis started. The setting is appendonly yes, so it looked only for the append-only file. There is none, so the memory is empty. It didn't look at dump.rdb." }
        : { ...s, up: true, memory: s.dump, text: `Redis started and loaded dump.rdb. It has ${s.dump} keys in memory.${s.dump === BACKUP ? " The data is back!" : ""}` };
  }
}
