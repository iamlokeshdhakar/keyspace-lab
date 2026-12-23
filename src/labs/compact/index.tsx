"use client";
import { load, type LabComponent } from "../load";

export const COMPACT_LABS: Record<string, LabComponent> = {
  "zset-tree": load(() => import("./zset-tree").then((m) => m.ZsetTreeLab)),
};
