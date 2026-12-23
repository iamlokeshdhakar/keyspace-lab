"use client";
import { load, type LabComponent } from "../load";

export const MODULES_LABS: Record<string, LabComponent> = {
  json: load(() => import("./json").then((m) => m.JsonLab)),
  sketch: load(() => import("./sketch").then((m) => m.SketchLab)),
  array: load(() => import("./array").then((m) => m.ArrayLab)),
  vector: load(() => import("./vector").then((m) => m.VectorLab)),
  timeseries: load(() => import("./timeseries").then((m) => m.TimeSeriesLab)),
};
