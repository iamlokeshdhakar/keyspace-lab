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
import type { Challenge } from "./kit";

export * from "./kit";
export const CHALLENGES: Challenge[] = [...FOUNDATIONS, ...CORE, ...COMPACT, ...TYPES, ...MODULES, ...STORAGE, ...PERFORMANCE, ...AVAILABILITY, ...PROGRAMMING, ...OPERATIONS];
export const challengeById = (id: string) => CHALLENGES.find((c) => c.id === id);
