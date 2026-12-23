/**
 * How long a full sync takes, and what the changes that arrive in the meantime do. Follows
 * startBgsaveForReplication and rdbPipeReadHandler in replication.c, and the limits in
 * checkClientOutputBufferLimits. With one connection the changes wait in the output buffer of
 * the primary. With two (repl-rdb-channel, on in 8.12) they wait in the memory of the replica.
 * All speeds are inputs. Deleting the old data is counted with the loading.
 */
export interface FullSyncParams { dataGb: number; sendMb: number; loadMb: number; changeMb: number; two: boolean; limitMb: number; softMb: number; softSec: number }
export const FULLSYNC: FullSyncParams = { dataGb: 10, sendMb: 100, loadMb: 100, changeMb: 1, two: true, limitMb: 256, softMb: 64, softSec: 60 };
export interface FullSyncResult {
  sendSec: number;
  loadSec: number;
  /** Changes that wait at the end of the loading, in MB. */
  waitingMb: number;
  /** Where most of them wait. */
  where: "primary" | "replica";
  /** The primary closes the connection after so many seconds, or null. */
  cutAt: number | null;
  why: "hard" | "soft" | null;
  catchUpSec: number;
  totalSec: number;
}
export function fullSync(p: FullSyncParams): FullSyncResult {
  const mb = p.dataGb * 1000;
  // Snapshot and changes share the line.
  const sendSec = mb / Math.max(1, p.sendMb - (p.two ? p.changeMb : 0));
  const loadSec = mb / p.loadMb;
  const busy = sendSec + loadSec;
  // What the replica collects before the rest has to wait on the primary: its own limit is the hard limit.
  const own = p.two ? p.limitMb : 0;
  const waitingMb = p.changeMb * busy;
  const reach = (x: number) => (p.changeMb > 0 ? (own + x) / p.changeMb : Infinity);
  const hard = reach(p.limitMb);
  const soft = reach(p.softMb) + p.softSec;
  const cut = Math.min(hard, soft);
  const cutAt = cut < busy ? cut : null;
  const catchUpSec = waitingMb / Math.max(1, p.sendMb - p.changeMb);
  return { sendSec, loadSec, waitingMb, where: p.two && waitingMb <= own ? "replica" : p.two ? "primary" : "primary", cutAt, why: cutAt === null ? null : hard <= soft ? "hard" : "soft", catchUpSec, totalSec: busy + catchUpSec };
}
/** The hard limit that would let this sync finish, when the soft limit stays a quarter of it. */
export const neededLimit = (p: FullSyncParams) => Math.ceil(p.two ? fullSync(p).waitingMb / 1.25 : fullSync(p).waitingMb * 4);
