/** The states of BACKUP (aof.c, Redis 8.10 and newer): backupStartCommand, backupSealCommand and the others. */
export type BackupStep = "idle" | "snapshotting" | "incrementing" | "sealed";
export interface BackupState {
  step: BackupStep;
  /** Keys on the running server. */
  keys: number;
  /** Keys in the base file, and keys at the moment of the seal. */
  base: number;
  sealed: number;
  /** Keys that the copy on the other computer brings back, or null if there is no copy that works. */
  copy: number | null;
  text: string;
}
export type BackupAction = "start" | "ready" | "write" | "seal" | "copy" | "cleanup";
export const BACKUP_INIT: BackupState = { step: "idle", keys: 1000, base: 0, sealed: 0, copy: null, text: "The server is running and has 1,000 keys. There is no backup yet." };
const n = (x: number) => x.toLocaleString("en-US");
export function files(s: BackupState): string[] {
  if (s.step === "incrementing") return ["appendonly.aof.3.base.rdb"];
  if (s.step === "sealed") return ["appendonly.aof.3.base.rdb", "appendonly.aof.3.incr.aof", "appendonly.aof.manifest"];
  return [];
}
export function backup(s: BackupState, a: BackupAction): BackupState {
  switch (a) {
    case "write":
      return { ...s, keys: s.keys + 100, text: `Clients added 100 keys. The server has ${n(s.keys + 100)} now.${s.step === "incrementing" || s.step === "snapshotting" ? " The new keys go into the incremental file, which belongs to the backup." : ""}` };
    case "start":
      if (s.step === "sealed") return { ...s, text: "(error) ERR A sealed backup exists, CLEANUP it first" };
      if (s.step !== "idle") return { ...s, text: "(error) ERR A backup is already in progress, ABORT it first" };
      return { ...s, step: "snapshotting", base: s.keys, text: `BACKUP START: a child process writes the base file with ${n(s.keys)} keys. Clients go on working.` };
    case "ready":
      return s.step === "snapshotting" ? { ...s, step: "incrementing", text: "The base file is complete. BACKUP LIST shows it, and you may already begin to copy it." } : s;
    case "seal":
      if (s.step !== "incrementing") return { ...s, text: "(error) ERR No backup ready to seal (must be in the incrementing state)" };
      return { ...s, step: "sealed", sealed: s.keys, text: `BACKUP SEAL: the backup is closed. It holds the ${n(s.keys)} keys of this moment, and it never changes again.` };
    case "copy":
      if (s.step === "sealed") return { ...s, copy: s.sealed, text: `You copied the three files to another computer. A server that loads them has ${n(s.sealed)} keys.` };
      return { ...s, text: s.step === "incrementing" ? "There is only the base file so far. Without the manifest, the copy is not complete. Seal the backup first." : "There is nothing to copy yet." };
    case "cleanup":
      if (s.step === "snapshotting" || s.step === "incrementing") return { ...s, text: "(error) ERR Backup is in progress" };
      return { ...s, step: "idle", text: `BACKUP CLEANUP: the files of the backup are deleted on this computer.${s.copy === null ? " You had not copied them, so this backup is gone." : " Your copy on the other computer is still there."}` };
  }
}
