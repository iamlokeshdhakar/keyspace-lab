"use client";
import { load, type LabComponent } from "../load";

export const OPERATIONS_LABS: Record<string, LabComponent> = {
  operations: load(() => import("./operations").then((m) => m.OperationsLab)),
  source: load(() => import("./source").then((m) => m.SourceLab)),
};
