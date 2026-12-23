/** Commands of the types that have no structure of their own in redis.ts. commands.ts calls this once. */
import { registerBits } from "./bits";
import { registerGeo } from "./geo";
import { registerHll } from "./hll";
import type { Def } from "./kit";
import { registerStream } from "./stream";

export function registerExt(def: Def): void {
  registerBits(def);
  registerHll(def);
  registerGeo(def);
  registerStream(def);
}
