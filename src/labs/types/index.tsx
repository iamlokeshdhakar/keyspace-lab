"use client";
import { load, type LabComponent } from "../load";

export const TYPES_LABS: Record<string, LabComponent> = {
  model: load(() => import("./model").then((m) => m.ModelLab)),
  bitmap: load(() => import("./bitmap").then((m) => m.BitmapLab)),
  hll: load(() => import("./hll").then((m) => m.HllLab)),
  geo: load(() => import("./geo").then((m) => m.GeoLab)),
  watching: load(() => import("./watching").then((m) => m.WatchingLab)),
  stream: load(() => import("./stream").then((m) => m.StreamLab)),
};
