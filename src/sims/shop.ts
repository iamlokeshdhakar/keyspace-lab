/** A shop that grows by half every month, and the servers that it runs on. Built on the arithmetic in growth.ts. */
import { plan, type Setup } from "./growth";

export interface Shop {
  month: number;
  ram: number;
  shards: number;
  replicas: number;
  readReplicas: boolean;
  log: { text: string; kind: "info" | "good" | "bad" }[];
}
/** Thousands of commands per second, and GB, in the first month. */
const FIRST = { ops: 20, data: 6 };
export const GROWTH = 1.5;
export const MAX_RAM = 128;
export const CPU = 100;
/** The way to the server and back, and the work for one command, in microseconds. */
export const TRIP = 500;
export const WORK = 1000 / CPU;

export const initShop = (): Shop => ({ month: 1, ram: 16, shards: 1, replicas: 0, readReplicas: false, log: [{ text: "The shop opens with one server and 16 GB.", kind: "info" }] });
export function look(s: Shop) {
  const f = GROWTH ** (s.month - 1);
  const setup: Setup = { ops: FIRST.ops * f, data: FIRST.data * f, reads: 90, value: 500, hot: 0, ram: s.ram, cpu: CPU, net: 10, shards: s.shards, replicas: s.replicas, readReplicas: s.readReplicas, local: 0, copies: 1, headroom: 50 };
  const p = plan(setup);
  const [mem, cpu] = p.uses;
  // One worker with a line in front of it: the fuller it is, the longer the line.
  const latency = cpu.used >= 1 ? Infinity : TRIP + WORK / (1 - cpu.used);
  return {
    ops: setup.ops,
    data: setup.data,
    memory: mem.used,
    cpu: cpu.used,
    served: setup.ops * Math.min(1, 1 / cpu.used),
    latency,
    servers: p.servers,
    survives: s.replicas > 0,
    ok: mem.used <= 1 && cpu.used <= 1,
  };
}
export type ShopAction = "month" | "bigger" | "replica" | "reads" | "primaries" | "reset";
export function shopReducer(s: Shop, a: ShopAction): Shop {
  const next = (x: Partial<Shop>, text: string): Shop => {
    const st = { ...s, ...x };
    const v = look(st);
    const kind = v.ok ? "good" : "bad";
    const now = v.ok ? "Everything fits." : [v.memory > 1 ? "The memory is too small." : "", v.cpu > 1 ? "A main thread has too much to do." : ""].filter(Boolean).join(" ");
    return { ...st, log: [...s.log, { text: `${text} ${now}`, kind: kind as "good" | "bad" }].slice(-30) };
  };
  switch (a) {
    case "reset":
      return initShop();
    case "month":
      return s.month >= 12 ? s : next({ month: s.month + 1 }, `Month ${s.month + 1}: half as much again.`);
    case "bigger":
      return s.ram >= MAX_RAM ? s : next({ ram: s.ram * 2 }, `Bigger servers, with ${s.ram * 2} GB each.`);
    case "replica":
      return s.replicas >= 3 ? s : next({ replicas: s.replicas + 1 }, `One more replica for each primary, so ${s.replicas + 1}.`);
    case "reads":
      return next({ readReplicas: !s.readReplicas }, s.readReplicas ? "All reads go to the primary again." : "Replicas answer reads, too.");
    case "primaries": {
      const shards = s.shards === 1 ? 3 : s.shards + 1;
      return s.shards >= 12 ? s : next({ shards }, s.shards === 1 ? "The shop moves to a cluster with 3 primaries." : `One more primary, so ${shards}.`);
    }
  }
}
