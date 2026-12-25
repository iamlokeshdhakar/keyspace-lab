"use client";
import { load, type LabComponent } from "../load";

export const PERFORMANCE_LABS: Record<string, LabComponent> = {
  network: load(() => import("./network").then((m) => m.NetworkLab)),
  workload: load(() => import("./workload").then((m) => m.WorkloadLab)),
  incident: load(() => import("./incident").then((m) => m.IncidentLab)),
  "cache-strategy": load(() => import("./cache-strategy").then((m) => m.CacheStrategyLab)),
  lock: load(() => import("./lock").then((m) => m.LockLab)),
  stampede: load(() => import("./stampede").then((m) => m.StampedeLab)),
};
