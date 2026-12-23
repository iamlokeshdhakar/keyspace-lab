/** Capacity as plain arithmetic: how full the busiest server is, resource by resource. */
export interface Load {
  /** Thousands of commands per second. */
  ops: number;
  /** Percent of commands that read. */
  reads: number;
  /** Data in memory, in GB. */
  data: number;
  /** Bytes per value. */
  value: number;
  /** Percent of all commands that go to one key. */
  hot: number;
}
export interface Machine {
  ram: number;
  /** Thousands of commands per second one main thread sustains. A number you measure yourself. */
  cpu: number;
  /** Gbit per second in each direction. */
  net: number;
}
export interface Design {
  shards: number;
  replicas: number;
  /** Send reads to the replicas as well as to the primary. */
  readReplicas: boolean;
  /** Percent of reads of the hot key that the application answers from its own memory. */
  local: number;
  /** The hot key stored under this many names. */
  copies: number;
  /** Percent of extra memory for copy-on-write, buffers and growth. */
  headroom: number;
}
export interface Setup extends Load, Machine, Design {}
export type Resource = "Memory" | "Main thread" | "Network";
export interface Use {
  resource: Resource;
  /** 1 means full. */
  used: number;
  text: string;
}

export interface Plan {
  uses: Use[];
  first: Use;
  /** How many times the whole workload could grow before the first resource is full. */
  room: number;
  servers: number;
  /** Thousands of commands per second on the busiest primary and on one of its replicas. */
  primary: number;
  replica: number;
}

export function plan(s: Setup): Plan {
  const hot = s.hot / 100;
  const reads = (s.ops * s.reads) / 100;
  const writes = s.ops - reads;
  // Copies of the hot key land on different shards until there are more copies than shards.
  const here = Math.ceil(s.copies / s.shards);
  const shardReads = (reads * (1 - hot)) / s.shards + (reads * hot * (1 - s.local / 100) * here) / s.copies;
  const shardWrites = (writes * (1 - hot)) / s.shards + writes * hot * here;
  const readers = s.readReplicas ? s.replicas + 1 : 1;
  const primary = shardWrites + shardReads / readers;
  // A replica runs every write of its primary, and its share of the reads.
  const replica = s.replicas ? shardWrites + (s.readReplicas ? shardReads / readers : 0) : 0;
  const gbit = (kops: number) => (kops * 1000 * s.value * 8) / 1e9;
  const out = gbit(shardReads / readers) + gbit(shardWrites) * s.replicas;
  const net = Math.max(out, gbit(shardWrites));
  const need = (s.data / s.shards) * (1 + s.headroom / 100);
  const busiest = Math.max(primary, replica);
  const uses: Use[] = [
    { resource: "Memory", used: need / s.ram, text: `${need.toFixed(1)} of ${s.ram} GB` },
    { resource: "Main thread", used: busiest / s.cpu, text: `${Math.round(busiest)}k of ${s.cpu}k commands in a second` },
    { resource: "Network", used: net / s.net, text: `${net.toFixed(2)} of ${s.net} Gbit/s` },
  ];
  const first = uses.reduce((a, b) => (b.used > a.used ? b : a));
  return { uses, first, room: 1 / first.used, servers: s.shards * (1 + s.replicas), primary, replica };
}

/** The fewest shards for which nothing is over the limit, or null if more shards never get there. */
export function shardsNeeded(s: Setup, limit = 1, max = 1000): number | null {
  for (let shards = 1; shards <= max; shards++) if (plan({ ...s, shards }).first.used <= limit) return shards;
  return null;
}

const MACHINE: Machine = { ram: 32, cpu: 100, net: 10 };
const SMALL: Design = { shards: 1, replicas: 1, readReplicas: false, local: 0, copies: 1, headroom: 50 };
export const PRESETS: Record<string, Setup> = {
  capacity: { ...MACHINE, ...SMALL, ops: 60, reads: 80, data: 40, value: 1000, hot: 0 },
  replicas: { ...MACHINE, ...SMALL, ops: 180, reads: 90, data: 12, value: 1000, hot: 0 },
  hotkey: { ...MACHINE, ...SMALL, shards: 4, ops: 300, reads: 90, data: 40, value: 1000, hot: 40 },
};
