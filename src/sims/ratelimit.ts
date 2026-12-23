/** Rate limiting algorithms over one request timeline, plus the read-then-write race. */
export type Algo = "fixed" | "log" | "counter" | "bucket";
export interface Decision {
  t: number;
  allowed: boolean;
  detail: string;
}
export interface LimitResult {
  decisions: Decision[];
  allowed: number;
  /** Most requests let through in any window-length span, anywhere on the timeline. */
  worstWindow: number;
  /** Values the algorithm keeps in Redis for this one user at its busiest. */
  peakState: number;
}

export type Pattern = "steady" | "burst" | "boundary";
/** Request times in ms. A burst takes a tenth of a window. `boundary` puts one just before a window ends and one just after. */
export function traffic(p: Pattern, limit: number, windowMs: number): number[] {
  if (p === "steady") return Array.from({ length: limit * 3 }, (_, i) => Math.round((i * windowMs * 2) / (limit * 3)));
  if (p === "burst") return Array.from({ length: limit * 2 }, (_, i) => Math.round(windowMs * (0.3 + (i * 0.1) / (limit * 2))));
  const gap = (windowMs * 0.1) / limit;
  return Array.from({ length: limit * 2 }, (_, i) => Math.round(windowMs + (i - limit + 0.5) * gap));
}

export function runLimiter(algo: Algo, times: number[], limit: number, windowMs: number): LimitResult {
  const decisions: Decision[] = [];
  let peak = 0;
  const counts = new Map<number, number>();
  let log: number[] = [];
  let tokens = limit;
  let last = times[0] ?? 0;
  for (const t of times) {
    let allowed = false;
    let detail = "";
    const w = Math.floor(t / windowMs);
    if (algo === "fixed") {
      const n = (counts.get(w) ?? 0) + 1;
      counts.set(w, n);
      allowed = n <= limit;
      detail = `INCR limit:${w} is ${n}`;
      peak = Math.max(peak, 1);
    } else if (algo === "log") {
      log = log.filter((x) => x > t - windowMs);
      allowed = log.length < limit;
      if (allowed) log.push(t);
      detail = `ZCARD is ${log.length}`;
      peak = Math.max(peak, log.length);
    } else if (algo === "counter") {
      const cur = counts.get(w) ?? 0;
      const prev = counts.get(w - 1) ?? 0;
      const est = prev * (1 - (t % windowMs) / windowMs) + cur;
      allowed = est + 1 <= limit;
      if (allowed) counts.set(w, cur + 1);
      detail = `estimate ${est.toFixed(1)}`;
      peak = Math.max(peak, 2);
    } else {
      tokens = Math.min(limit, tokens + ((t - last) * limit) / windowMs);
      last = t;
      allowed = tokens >= 1;
      if (allowed) tokens -= 1;
      detail = `${tokens.toFixed(1)} tokens left`;
      peak = Math.max(peak, 2);
    }
    decisions.push({ t, allowed, detail });
  }
  const ok = decisions.filter((d) => d.allowed).map((d) => d.t);
  let worst = 0;
  for (let i = 0, j = 0; i < ok.length; i++) {
    while (ok[i] - ok[j] >= windowMs) j++;
    worst = Math.max(worst, i - j + 1);
  }
  return { decisions, allowed: ok.length, worstWindow: worst, peakState: peak };
}

export interface RaceStep {
  at: number;
  server: string;
  text: string;
  bad?: boolean;
}
/**
 * N app servers each handle one request at the same moment, with `used` already spent.
 * "getset" reads, decides, then writes; the others are a single atomic step.
 */
export function runRace(method: "getset" | "incr" | "lua", servers: number, used: number, limit: number): { steps: RaceStep[]; allowed: number; final: number } {
  const steps: RaceStep[] = [];
  let stored = used;
  let allowed = 0;
  const name = (i: number) => `app-${i + 1}`;
  if (method === "getset") {
    const seen = Array.from({ length: servers }, (_, i) => (steps.push({ at: steps.length, server: name(i), text: `GET count → ${stored}` }), stored));
    seen.forEach((v, i) => {
      if (v < limit) {
        stored = v + 1;
        allowed++;
        steps.push({ at: steps.length, server: name(i), text: `${v} is less than ${limit}: allow. SET count ${stored}`, bad: allowed > limit - used });
      } else steps.push({ at: steps.length, server: name(i), text: `${v} is not less than ${limit}: refuse` });
    });
  } else
    for (let i = 0; i < servers; i++) {
      if (method === "incr") {
        stored++;
        const ok = stored <= limit;
        if (ok) allowed++;
        steps.push({ at: i, server: name(i), text: `INCR count → ${stored}: ${ok ? `not more than ${limit}, allow` : `more than ${limit}, refuse`}` });
      } else {
        const ok = stored < limit;
        if (ok) {
          stored++;
          allowed++;
        }
        steps.push({ at: i, server: name(i), text: `script → ${ok ? `one request left: allow, the count is now ${stored}` : `no request left: refuse, the count stays ${stored}`}` });
      }
    }
  return { steps, allowed, final: stored };
}
