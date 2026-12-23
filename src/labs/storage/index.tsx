"use client";
import { load, type LabComponent } from "../load";

export const MemoryInfoLab = load(() => import("./memory-info").then((m) => m.MemoryInfoLab));
export const MemoryDefragLab = load(() => import("./memory-defrag").then((m) => m.MemoryDefragLab));
export const RdbFileLab = load(() => import("./rdb-file").then((m) => m.RdbFileLab));
export const RdbRestoreLab = load(() => import("./rdb-restore").then((m) => m.RdbRestoreLab));
export const AofLogLab = load(() => import("./aof-log").then((m) => m.AofLogLab));
export const AofRepairLab = load(() => import("./aof-log").then((m) => m.AofRepairLab));

export const STORAGE_LABS: Record<string, LabComponent> = {
  durability: load(() => import("./durability").then((m) => m.DurabilityLab)),
};
