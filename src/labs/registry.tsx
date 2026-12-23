"use client";
import { useState } from "react";
import { LabContext } from "@/components/ui";
import { FOUNDATIONS_LABS } from "./foundations";
import { load, type LabComponent } from "./load";
import { COMPACT_LABS } from "./compact";
import { TYPES_LABS } from "./types";
import { MODULES_LABS } from "./modules";
import { STORAGE_LABS } from "./storage";
import { PERFORMANCE_LABS } from "./performance";
import { AVAILABILITY_LABS } from "./availability";
import { PROGRAMMING_LABS } from "./programming";
import { OPERATIONS_LABS } from "./operations";

/** Each group of labs is its own chunk, so a lesson only downloads what it shows. */
export const LAB_COMPONENTS: Record<string, LabComponent> = {
  terminal: load(() => import("./basics").then((m) => m.TerminalLab)),
  resp: load(() => import("./basics").then((m) => m.RespLab)),
  journey: load(() => import("./basics").then((m) => m.JourneyLab)),
  ...FOUNDATIONS_LABS,
  string: load(() => import("./structures").then((m) => m.StringLab)),
  list: load(() => import("./structures").then((m) => m.ListLab)),
  hash: load(() => import("./structures").then((m) => m.HashLab)),
  set: load(() => import("./structures").then((m) => m.SetLab)),
  skiplist: load(() => import("./structures").then((m) => m.SkipListLab)),
  memory: load(() => import("./structures").then((m) => m.MemoryLab)),
  eviction: load(() => import("./memory-pressure").then((m) => m.EvictionLab)),
  expiration: load(() => import("./memory-pressure").then((m) => m.ExpirationLab)),
  rdb: load(() => import("./persistence").then((m) => m.RdbLab)),
  aof: load(() => import("./persistence").then((m) => m.AofLab)),
  "event-loop": load(() => import("./distributed").then((m) => m.EventLoopLab)),
  replication: load(() => import("./distributed").then((m) => m.ReplicationLab)),
  cluster: load(() => import("./distributed").then((m) => m.ClusterLab)),
  ...COMPACT_LABS,
  ...TYPES_LABS,
  ...MODULES_LABS,
  ...STORAGE_LABS,
  ...PERFORMANCE_LABS,
  ...AVAILABILITY_LABS,
  ...PROGRAMMING_LABS,
  ...OPERATIONS_LABS,
};

/** `alone` is the lab on its own page, where no lesson around it says what to do. Reset starts the lab afresh. */
export function Lab({ id, variant, alone = false }: { id: string; variant?: string; alone?: boolean }) {
  const [run, setRun] = useState(0);
  const C = LAB_COMPONENTS[id];
  return C ? (
    <LabContext.Provider value={{ variant, alone, run, restart: () => setRun(run + 1) }}>
      <C key={run} variant={variant || undefined} />
    </LabContext.Provider>
  ) : null;
}
