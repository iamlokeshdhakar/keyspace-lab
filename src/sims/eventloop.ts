/**
 * One main thread serving many sockets, modelled after aeProcessEvents (ae.c):
 * wait for readable sockets, then for each one read, parse and execute, and write all
 * replies in beforeSleep. With I/O threads, reading, parsing and writing move off the main
 * thread (iothread.c); execution never does. All costs are inputs, in microseconds.
 */
export interface LoopParams {
  clients: number;
  /** Gap between one client's reply and its next request. */
  thinkUs: number;
  rttUs: number;
  readUs: number;
  execUs: number;
  writeUs: number;
  ioThreads: number;
  slowAtUs: number;
  /** 0 disables the slow command. Sent by client 0. */
  slowUs: number;
  durationUs: number;
}
export interface LoopRequest {
  client: number;
  sent: number;
  arrived: number;
  execStart: number;
  execEnd: number;
  replied: number;
  slow: boolean;
  tick: number;
}
export interface LoopResult {
  requests: LoopRequest[];
  busyUs: number;
  ticks: number;
  p50: number;
  p99: number;
  max: number;
}

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

export function runLoop(p: LoopParams): LoopResult {
  const half = p.rttUs / 2;
  const next = Array.from({ length: p.clients }, (_, i) => i * (p.execUs + p.readUs) * 0.7);
  const waiting: { client: number; sent: number; arrived: number; slow: boolean }[] = next.map((t, client) => ({ client, sent: t, arrived: t + half, slow: false }));
  const out: LoopRequest[] = [];
  let slowDone = p.slowUs <= 0;
  let now = 0;
  let busy = 0;
  let ticks = 0;
  while (waiting.length) {
    waiting.sort((a, b) => a.arrived - b.arrived || a.client - b.client);
    if (waiting[0].sent > p.durationUs) break;
    if (waiting[0].arrived > now) now = waiting[0].arrived;
    // One turn of the loop: everything readable right now.
    const ready = waiting.filter((r) => r.arrived <= now);
    for (const r of ready) waiting.splice(waiting.indexOf(r), 1);
    ticks++;
    const threads = Math.max(0, p.ioThreads - 1);
    if (threads > 0) now += (ready.length * p.readUs) / Math.min(threads, ready.length);
    const execs: { r: (typeof ready)[number]; s: number; e: number; slow: boolean }[] = [];
    let mainBusy = 0;
    for (const r of ready) {
      const slow = !slowDone && r.client === 0 && r.sent >= p.slowAtUs;
      if (slow) slowDone = true;
      if (threads === 0) {
        now += p.readUs;
        mainBusy += p.readUs;
      }
      const s = now;
      now += slow ? p.slowUs : p.execUs;
      mainBusy += now - s;
      execs.push({ r, s, e: now, slow });
    }
    execs.forEach(({ r, s, e, slow }, i) => {
      const done = threads === 0 ? now + p.writeUs * (i + 1) : now + p.writeUs * (Math.floor(i / threads) + 1);
      const replied = done + half;
      out.push({ client: r.client, sent: r.sent, arrived: r.arrived, execStart: s, execEnd: e, replied, slow, tick: ticks });
      const sent = replied + p.thinkUs;
      waiting.push({ client: r.client, sent, arrived: sent + half, slow: false });
    });
    if (threads === 0) {
      now += p.writeUs * execs.length;
      mainBusy += p.writeUs * execs.length;
    }
    busy += mainBusy;
    if (ticks > 20000) break;
  }
  const lat = out.map((r) => r.replied - r.sent).sort((a, b) => a - b);
  return { requests: out, busyUs: busy, ticks, p50: percentile(lat, 50), p99: percentile(lat, 99), max: lat[lat.length - 1] ?? 0 };
}
