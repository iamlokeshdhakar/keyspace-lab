import { CORE } from "./core";
import { FOUNDATIONS } from "./foundations";
import { COMPACT } from "./compact";
import { TYPES } from "./types";
import { MODULES } from "./modules";
import { STORAGE } from "./storage";
import { PERFORMANCE } from "./performance";
import { AVAILABILITY } from "./availability";
import { PROGRAMMING } from "./programming";
import { OPERATIONS } from "./operations";
import type { LabMeta } from "./meta";

export type { LabMeta };
/** In the order of the course. */
export const LABS: LabMeta[] = [...FOUNDATIONS, ...CORE, ...COMPACT, ...TYPES, ...MODULES, ...STORAGE, ...PERFORMANCE, ...AVAILABILITY, ...PROGRAMMING, ...OPERATIONS].sort((a, b) => a.module - b.module);
export const labById = (id: string) => LABS.find((l) => l.id === id);
