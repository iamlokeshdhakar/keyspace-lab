"use client";
import dynamic from "next/dynamic";
import type { ComponentType } from "react";

export type LabComponent = ComponentType<{ variant?: string }>;
/** A lab in its own chunk, so a lesson only downloads what it shows. */
export const load = (f: () => Promise<LabComponent>): LabComponent => dynamic(f, { loading: () => <p className="muted">Loading the lab…</p> });
