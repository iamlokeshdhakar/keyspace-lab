/**
 * INFO memory and MEMORY DOCTOR from raw allocator figures, following getMemoryOverheadData()
 * and getMemoryDoctorReport() in object.c (Redis 8.12.2). The scenarios are invented servers;
 * the arithmetic and the thresholds are the source's.
 */
const MB = 1024 * 1024;
const GB = 1024 * MB;

export interface MemScenario {
  id: string;
  name: string;
  story: string;
  /** zmalloc_used: what Redis asked for and hasn't freed. */
  used: number;
  peak: number;
  startup: number;
  rss: number;
  allocated: number;
  active: number;
  resident: number;
  /** Free space inside small-bin slabs, which active defrag can recover. */
  fragSmallbins: number;
  clients: number;
  clientsNormal: number;
  replicas: number;
  /** server.repl_buffer_mem: the backlog plus whatever replicas haven't read. */
  replBuffer: number;
  backlogSize: number;
  dbOverhead: number;
  scripts: number;
  diagnosis: Diagnosis;
  why: string;
}

export const DIAGNOSES = [
  ["healthy", "Nothing is wrong"],
  ["frag", "Too many gaps between the data"],
  ["peak", "Left over from a big delete"],
  ["replica", "A replica is too slow"],
  ["clients", "Too many connections"],
  ["swap", "A part is on the disk (swap)"],
] as const;
export type Diagnosis = (typeof DIAGNOSES)[number][0];

const base = { startup: 1 * MB, scripts: 4, replicas: 1, backlogSize: 1 * MB, replBuffer: 1 * MB, clients: 120, clientsNormal: 3 * MB };
export const SCENARIOS: MemScenario[] = [
  {
    ...base, id: "healthy", name: "Server 1", story: "This cache has been running for a month.",
    used: 4 * GB, peak: 4.2 * GB, rss: 4.6 * GB, allocated: 3.95 * GB, active: 4.15 * GB, resident: 4.3 * GB, fragSmallbins: 0.12 * GB, dbOverhead: 0.35 * GB,
    diagnosis: "healthy", why: "RSS is 15% higher than used_memory. That is normal. The peak is close to today, and the clients and replicas need little.",
  },
  {
    ...base, id: "fragmented", name: "Server 2", story: "It stores sessions. Over the last week, the values grew from about 80 to about 200 bytes.",
    used: 6 * GB, peak: 6.3 * GB, rss: 11 * GB, allocated: 5.95 * GB, active: 10.4 * GB, resident: 10.7 * GB, fragSmallbins: 4.3 * GB, dbOverhead: 0.6 * GB,
    diagnosis: "frag", why: "The peak is close to used_memory, so nothing big was deleted. But more than 4 GB are gaps: allocator_frag_ratio is 1.72. The new values don't fit into the old gaps. Active defragmentation can help here.",
  },
  {
    ...base, id: "deleted", name: "Server 3", story: "Yesterday a program deleted two thirds of the keys.",
    used: 3 * GB, peak: 9 * GB, rss: 8.8 * GB, allocated: 2.95 * GB, active: 8.4 * GB, resident: 8.6 * GB, fragSmallbins: 5.3 * GB, dbOverhead: 0.3 * GB,
    diagnosis: "peak", why: "The peak is three times as high as used_memory. The gaps are the places of the deleted keys. New keys of about the same size will fill them. So wait, if the data will grow again.",
  },
  {
    ...base, id: "replica", name: "Server 4", story: "It has two replicas. One of them is far away, and its connection is slow.", replicas: 2, backlogSize: 64 * MB, replBuffer: 1.25 * GB,
    used: 5.5 * GB, peak: 5.6 * GB, rss: 5.95 * GB, allocated: 5.45 * GB, active: 5.6 * GB, resident: 5.75 * GB, fragSmallbins: 0.1 * GB, dbOverhead: 0.4 * GB,
    diagnosis: "replica", why: "mem_clients_slaves is more than 1 GB. These are changes that a replica has not read yet. INFO replication shows which one is behind.",
  },
  {
    ...base, id: "clients", name: "Server 5", story: "40 programs use it, and each one keeps 200 connections open.", clients: 8000, clientsNormal: 760 * MB,
    used: 3.2 * GB, peak: 3.3 * GB, rss: 3.6 * GB, allocated: 3.15 * GB, active: 3.3 * GB, resident: 3.45 * GB, fragSmallbins: 0.08 * GB, dbOverhead: 0.25 * GB,
    diagnosis: "clients", why: "The connections need 760 MB. That is almost a quarter of used_memory. The programs should keep fewer connections open.",
  },
  {
    ...base, id: "swap", name: "Server 6", story: "Since this morning, every command is much slower than before.",
    used: 14 * GB, peak: 14.1 * GB, rss: 11 * GB, allocated: 13.9 * GB, active: 14.2 * GB, resident: 14.4 * GB, fragSmallbins: 0.2 * GB, dbOverhead: 1.1 * GB,
    diagnosis: "swap", why: "RSS is smaller than used_memory. So 3 GB are not in memory but on the disk, and reading them is slow. The computer needs more memory, or Redis less data.",
  },
];

export interface MemInfo {
  used_memory: number;
  used_memory_rss: number;
  used_memory_peak: number;
  used_memory_peak_perc: number;
  used_memory_overhead: number;
  used_memory_startup: number;
  used_memory_dataset: number;
  used_memory_dataset_perc: number;
  allocator_frag_ratio: number;
  allocator_frag_bytes: number;
  allocator_rss_ratio: number;
  allocator_rss_bytes: number;
  rss_overhead_ratio: number;
  rss_overhead_bytes: number;
  mem_fragmentation_ratio: number;
  mem_fragmentation_bytes: number;
  mem_replication_backlog: number;
  mem_clients_slaves: number;
  mem_clients_normal: number;
}

/** The INFO memory fields that the doctor reads, computed as object.c does. */
export function memInfo(s: MemScenario): MemInfo {
  const slaves = s.replicas && s.replBuffer > s.backlogSize ? s.replBuffer - s.backlogSize : 0;
  const backlog = s.replicas && s.replBuffer > s.backlogSize ? s.backlogSize : s.replBuffer;
  const overhead = s.startup + backlog + slaves + s.clientsNormal + s.dbOverhead;
  const dataset = s.used > overhead ? s.used - overhead : 0;
  const net = s.used > s.startup ? s.used - s.startup : 1;
  return {
    used_memory: s.used,
    used_memory_rss: s.rss,
    used_memory_peak: s.peak,
    used_memory_peak_perc: (s.used * 100) / s.peak,
    used_memory_overhead: overhead,
    used_memory_startup: s.startup,
    used_memory_dataset: dataset,
    used_memory_dataset_perc: (dataset * 100) / net,
    allocator_frag_ratio: s.fragSmallbins / s.allocated + 1,
    allocator_frag_bytes: s.fragSmallbins,
    allocator_rss_ratio: s.resident / s.active,
    allocator_rss_bytes: s.resident - s.active,
    rss_overhead_ratio: s.rss / s.resident,
    rss_overhead_bytes: s.rss - s.resident,
    mem_fragmentation_ratio: s.rss / s.used,
    mem_fragmentation_bytes: s.rss - s.used,
    mem_replication_backlog: backlog,
    mem_clients_slaves: slaves,
    mem_clients_normal: s.clientsNormal,
  };
}

export interface DoctorCheck {
  id: "empty" | "peak" | "frag" | "allocfrag" | "allocrss" | "procrss" | "clientbuf" | "replicabuf" | "scripts";
  label: string;
  /** The measured value, as text. */
  value: string;
  rule: string;
  fired: boolean;
}

const r2 = (x: number) => x.toFixed(2);
const mb = (x: number) => `${Math.round(x / MB).toLocaleString("en-US")} MB`;

/** Every check getMemoryDoctorReport() makes, with its threshold. */
export function doctor(s: MemScenario): DoctorCheck[] {
  const m = memInfo(s);
  if (s.used < 5 * MB) return [{ id: "empty", label: "The server is almost empty", value: mb(s.used), rule: "used_memory is under 5 MB", fired: true }];
  const normalClients = s.clients - s.replicas;
  const perClient = normalClients > 0 ? m.mem_clients_normal / normalClients : 0;
  return [
    { id: "peak", label: "The peak is much higher than today", value: r2(s.peak / s.used), rule: "peak ÷ used_memory is above 1.5", fired: s.peak / s.used > 1.5 },
    { id: "frag", label: "RSS is much higher than used_memory", value: `${r2(m.mem_fragmentation_ratio)}, ${mb(m.mem_fragmentation_bytes)}`, rule: "the ratio is above 1.4, and the difference above 10 MB", fired: m.mem_fragmentation_ratio > 1.4 && m.mem_fragmentation_bytes > 10 * MB },
    { id: "allocfrag", label: "Many gaps between the data", value: `${r2(m.allocator_frag_ratio)}, ${mb(m.allocator_frag_bytes)}`, rule: "allocator_frag_ratio is above 1.1, with more than 10 MB", fired: m.allocator_frag_ratio > 1.1 && m.allocator_frag_bytes > 10 * MB },
    { id: "allocrss", label: "Many empty pages", value: `${r2(m.allocator_rss_ratio)}, ${mb(m.allocator_rss_bytes)}`, rule: "allocator_rss_ratio is above 1.1, with more than 10 MB", fired: m.allocator_rss_ratio > 1.1 && m.allocator_rss_bytes > 10 * MB },
    { id: "procrss", label: "Much memory outside the allocator", value: `${r2(m.rss_overhead_ratio)}, ${mb(m.rss_overhead_bytes)}`, rule: "rss_overhead_ratio is above 1.1, with more than 10 MB", fired: m.rss_overhead_ratio > 1.1 && m.rss_overhead_bytes > 10 * MB },
    { id: "clientbuf", label: "Clients need much memory", value: `${Math.round(perClient / 1024).toLocaleString("en-US")} KB for each`, rule: "more than 200 KB for each client, on average", fired: perClient > 200 * 1024 },
    { id: "replicabuf", label: "Replicas need much memory", value: mb(m.mem_clients_slaves), rule: "more than 10 MB in the buffers for replicas", fired: s.replicas > 0 && m.mem_clients_slaves > 10 * MB },
    { id: "scripts", label: "Many stored scripts", value: s.scripts.toLocaleString("en-US"), rule: "more than 1,000 scripts", fired: s.scripts > 1000 },
  ];
}
