"use client";
import { load, type LabComponent } from "../load";

export const AVAILABILITY_LABS: Record<string, LabComponent> = {
  sentinel: load(() => import("./sentinel").then((m) => m.SentinelLab)),
  gossip: load(() => import("./gossip").then((m) => m.GossipLab)),
  growth: load(() => import("./growth").then((m) => m.GrowthLab)),
  partition: load(() => import("./partition").then((m) => m.PartitionLab)),
  "slot-migration": load(() => import("./slotmove").then((m) => m.SlotMigrationLab)),
};
