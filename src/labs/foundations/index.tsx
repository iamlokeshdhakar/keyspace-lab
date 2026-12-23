"use client";
import { load, type LabComponent } from "../load";

export const FOUNDATIONS_LABS: Record<string, LabComponent> = {
  visits: load(() => import("./visits").then((m) => m.VisitsLab)),
  anatomy: load(() => import("./anatomy").then((m) => m.AnatomyLab)),
  architectures: load(() => import("./architectures").then((m) => m.ArchLab)),
  lifecycle: load(() => import("./lifecycle").then((m) => m.LifecycleLab)),
  buffers: load(() => import("./buffers").then((m) => m.BuffersLab)),
  checks: load(() => import("./gate").then((m) => m.GateLab)),
  turn: load(() => import("./turn").then((m) => m.TurnLab)),
  block: load(() => import("./block").then((m) => m.BlockLab)),
  "list-walk": load(() => import("./listwalk").then((m) => m.ListWalkLab)),
  bucket: load(() => import("./bucket").then((m) => m.BucketLab)),
  pack: load(() => import("./pack").then((m) => m.PackLab)),
  "row-search": load(() => import("./rowsearch").then((m) => m.RowSearchLab)),
  "read-range": load(() => import("./readrange").then((m) => m.ReadRangeLab)),
  fit: load(() => import("./fit").then((m) => m.FitLab)),
};
