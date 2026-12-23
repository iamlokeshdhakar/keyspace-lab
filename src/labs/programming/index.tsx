"use client";
import { load, type LabComponent } from "../load";

export const PROGRAMMING_LABS: Record<string, LabComponent> = {
  script: load(() => import("./script").then((m) => m.ScriptLab)),
  messaging: load(() => import("./messaging").then((m) => m.MessagingLab)),
  transactions: load(() => import("./transactions").then((m) => m.TransactionsLab)),
};
