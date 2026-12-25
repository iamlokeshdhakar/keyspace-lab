/** The pieces of source code in content/walkthroughs, by id. scripts/check-walkthroughs.mjs compares them with a checkout of Redis. */
import aeProcessEvents from "../../content/walkthroughs/ae-process-events.json";
import call from "../../content/walkthroughs/call.json";
import initServer from "../../content/walkthroughs/init-server.json";
import moduleLoad from "../../content/walkthroughs/module-load.json";
import btreeInsert from "../../content/walkthroughs/btree-insert.json";
import btreeRank from "../../content/walkthroughs/btree-rank.json";
import dictRehash from "../../content/walkthroughs/dict-rehash.json";
import kvobjSet from "../../content/walkthroughs/kvobj-set.json";
import listpackInsert from "../../content/walkthroughs/listpack-insert.json";
import quicklistPush from "../../content/walkthroughs/quicklist-push.json";
import sdsMakeRoom from "../../content/walkthroughs/sds-make-room.json";
import zslInsert from "../../content/walkthroughs/zsl-insert.json";
import processCommand from "../../content/walkthroughs/process-command.json";
import activeExpire from "../../content/walkthroughs/active-expire.json";
import performEvictions from "../../content/walkthroughs/perform-evictions.json";
import rdbSaveBackground from "../../content/walkthroughs/rdb-save-background.json";
import flushAof from "../../content/walkthroughs/flush-aof.json";
import tryPartialResync from "../../content/walkthroughs/try-partial-resync.json";
import getNodeByQuery from "../../content/walkthroughs/get-node-by-query.json";
import clusterElection from "../../content/walkthroughs/cluster-election.json";

export interface WalkStep {
  /** First and last line of the excerpt, counted from 1. */
  from: number;
  to: number;
  note: string;
  vars: Record<string, string>;
}
export interface Walkthrough {
  title: string;
  file: string;
  symbol: string;
  /** Line of the file at which the excerpt begins. */
  line: number;
  /** What happens in the example. */
  intro: string;
  lines: string[];
  steps: WalkStep[];
}

export const WALKTHROUGHS = {
  "process-command": processCommand,
  "init-server": initServer,
  "ae-process-events": aeProcessEvents,
  call,
  "module-load": moduleLoad,
  "kvobj-set": kvobjSet,
  "sds-make-room": sdsMakeRoom,
  "dict-rehash": dictRehash,
  "zsl-insert": zslInsert,
  "btree-insert": btreeInsert,
  "btree-rank": btreeRank,
  "listpack-insert": listpackInsert,
  "quicklist-push": quicklistPush,
  "active-expire": activeExpire,
  "perform-evictions": performEvictions,
  "rdb-save-background": rdbSaveBackground,
  "flush-aof": flushAof,
  "try-partial-resync": tryPartialResync,
  "get-node-by-query": getNodeByQuery,
  "cluster-election": clusterElection,
} as unknown as Record<string, Walkthrough>;
