import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MiniRedis } from "@/engine/redis";
import { AnatomyLab } from "@/labs/foundations/anatomy";
import { ArchLab } from "@/labs/foundations/architectures";
import { FitLab } from "@/labs/foundations/fit";
import { VisitsLab } from "@/labs/foundations/visits";
import { EVENTS, PARTS } from "@/sims/anatomy";
import { flowReducer, flowStart, runArch, type ArchParams, type FlowAction, type FlowState } from "@/sims/arch";
import { advice, bytesPerItem, CASES, judge, memoryGb } from "@/sims/fit";
import { initVisits, VISIT_BYTES, visitsReducer, type Design, type VisitsState } from "@/sims/visits";

const click = (name: string | RegExp, i = 0) => fireEvent.click(screen.getAllByRole("button", { name })[i]);
const slide = (label: string | RegExp, value: number) => fireEvent.change(screen.getByLabelText(label, { selector: "input" }), { target: { value: String(value) } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find((x) => x);
const text = () => document.body.textContent ?? "";

describe("one list, two servers", () => {
  const play = (design: Design, order: string, keep = 5) => [...order].reduce<VisitsState>((s, who) => visitsReducer(s, { type: "step", who: who as "A" | "B" }), initVisits(design, keep));
  it("loses a visit without an error when two servers rewrite one value", () => {
    const s = play("opaque", "ABAB");
    expect(s).toMatchObject({ stored: [2], recorded: 2, missing: [1], retries: 0 });
  });
  it("refuses the second writer when the version is checked", () => {
    const s = play("checked", "ABABBB");
    expect(s).toMatchObject({ stored: [2, 1], recorded: 2, missing: [], retries: 1 });
  });
  it("loses nothing with a list, in any order", () => {
    for (const order of ["ABAB", "AABB", "BABA"]) expect(play("list", order)).toMatchObject({ stored: [4, 3, 2, 1], missing: [], retries: 0, trips: 4 });
  });
  it("counts what travels, and lets a crowd find the race", () => {
    for (const design of ["opaque", "checked", "list"] as const) {
      const s = visitsReducer(initVisits(design, 1000), { type: "crowd", seed: 7 });
      expect(s.recorded).toBe(100);
      if (design === "opaque") expect(s.missing.length).toBeGreaterThan(10);
      else expect(s.stored).toEqual(Array.from({ length: 100 }, (_, i) => 100 - i));
      if (design === "list") expect(s.bytes).toBe(100 * VISIT_BYTES);
      else expect(s.bytes).toBeGreaterThan(100 * VISIT_BYTES * 20);
    }
  });
  it("a visit is stored, lost or trimmed, never forgotten by the count", () => {
    for (let seed = 1; seed < 30; seed++) {
      const s = visitsReducer(initVisits("opaque", 1000), { type: "crowd", seed });
      expect([...s.stored, ...s.missing].sort((a, b) => a - b)).toEqual(Array.from({ length: s.recorded }, (_, i) => i + 1));
    }
  });
  it("works through its buttons", () => {
    render(<VisitsLab />);
    for (const w of ["A", "B"]) click(`Server ${w}: read the list`);
    for (const w of ["A", "B"]) click(`Server ${w}: write it back`);
    expect(stat("Visits lost")).toBe("1");
    expect(text()).toContain("but its copy was old");
    click("The same, but check for changes first");
    click("Record 100 visits at once");
    expect(stat("Visits lost")).toBe("0");
    expect(Number(stat("Refused, had to start again"))).toBeGreaterThan(0);
    click("A Redis list");
    slide(/Visits to keep/, 1000);
    expect(text()).toContain("LTRIM visits 0 999");
    click("Server A: send LPUSH and LTRIM");
    expect(text()).toContain("To save one, 40 B went over the network");
  });
});

describe("parts of a server", () => {
  it("every event moves between known parts, and only the main thread makes others wait", () => {
    const ids = new Set(PARTS.map((p) => p.id));
    for (const e of EVENTS)
      for (const h of e.hops) {
        expect(ids.has(h.from) && ids.has(h.to) && h.from !== h.to, `${e.id} ${h.text}`).toBe(true);
        if (h.from === "bio" || (h.from === "child" && h.to !== "main")) expect(h.blocks, h.text).toBe(false);
        if (h.from === "main") expect(h.blocks, h.text).toBe(true);
      }
  });
  it("steps through each event and explains each part", () => {
    render(<AnatomyLab />);
    for (const e of EVENTS) {
      click(e.name);
      for (let i = 1; i < e.hops.length; i++) click("Next step");
      expect(text()).toContain(e.moral);
      click("Back");
      expect(text()).toContain(`Step ${e.hops.length - 1} of ${e.hops.length}`);
    }
    click(/^Child process/);
    expect(text()).toContain("made to save the data to a file");
  });
});

describe("does Redis fit", () => {
  const by = (id: string) => CASES.find((c) => c.id === id)!.w;
  it("estimates memory as the simulator does", () => {
    for (const n of [8, 21, 22, 300, 2000]) {
      const r = new MiniRedis({});
      const key = "k".repeat(20);
      r.exec(["SET", key, "v".repeat(n)].join(" "));
      const kv = r.lookup(key, "peek")!;
      expect(Math.abs(bytesPerItem(n) - 8 - r.keyMemory(kv)), String(n)).toBeLessThanOrEqual(8);
    }
  });
  it("gives each example a reasoned answer", () => {
    expect(advice({ ...by("sessions"), dbMs: 2 })).toBe("database");
    expect(CASES.map((c) => [c.id, advice(c.w)])).toEqual([["catalog", "cache"], ["sessions", "primary"], ["board", "primary"], ["ledger", "database"], ["events", "database"]]);
  });
  it("turns each question into a failing check", () => {
    const w = by("sessions");
    const primary = (x: Partial<typeof w>) => judge({ ...w, ...x })[2].works;
    expect(primary({})).toBe(true);
    for (const x of [{ items: 5000 }, { loss: "none" }, { ask: "adhoc" }, { related: true }] as Partial<typeof w>[]) expect(primary(x), JSON.stringify(x)).toBe(false);
    expect(judge({ ...by("catalog"), dbMs: 2 })[1].works).toBe(false);
    expect(memoryGb({ ...w, items: 10 })).toBeCloseTo(memoryGb({ ...w, items: 5 }) * 2);
  });
  it("answers to the controls", () => {
    render(<FitLab />);
    click("Live leaderboard");
    slide(/How many things, in millions/, 5000);
    expect(text()).toContain("can't move old data to the disk");
    click("New questions all the time");
    expect(text()).toContain("build an extra list first");
    fireEvent.click(screen.getByRole("checkbox"));
    expect(text()).toContain("doesn't check such rules");
  });
});

describe("three architectures", () => {
  const p: ArchParams = { requests: 400, readPct: 100, keys: 5, skew: 0.5, redisMs: 0.5, pgReadMs: 8, pgWriteMs: 10, ttl: 400 };
  it("saves database queries only when keys repeat", () => {
    expect(runArch("cache", p).pgQueries).toBe(5);
    expect(runArch("pg", p).pgQueries).toBe(400);
    expect(runArch("primary", p).pgQueries).toBe(0);
    expect(runArch("cache", { ...p, keys: 500, skew: 0, ttl: 1 }).avgMs).toBeGreaterThan(runArch("pg", { ...p, keys: 500, skew: 0 }).avgMs);
  });
  it("matches the formula in the lesson", () => {
    const r = runArch("cache", { ...p, keys: 60, ttl: 40 });
    expect(r.avgMs).toBeCloseTo(p.redisMs + (1 - (r.hitRate ?? 0)) * (p.pgReadMs + p.redisMs), 6);
  });
  it("serves old answers only when a write goes round the application", () => {
    const w = { ...p, readPct: 80 };
    expect(runArch("cache", w).stale).toBe(0);
    expect(runArch("cache", { ...w, outsidePct: 50 }).stale).toBeGreaterThan(0);
    expect(runArch("cache", { ...w, outsidePct: 50, ttl: 5 }).stale).toBeLessThan(runArch("cache", { ...w, outsidePct: 50 }).stale);
    expect(runArch("pg", { ...w, outsidePct: 50 }).stale).toBe(0);
  });
  it("fails in the way each design fails", () => {
    const w = { ...p, readPct: 80, keys: 50, ttl: 100, unsaved: 50 };
    const run = (m: "pg" | "cache" | "primary", event: ArchParams["event"]) => runArch(m, { ...w, event });
    expect(run("cache", "redis-restart")).toMatchObject({ failed: 0, lost: 0 });
    expect(run("cache", "redis-restart").pgQueries).toBeGreaterThan(run("cache", "none").pgQueries);
    expect(run("primary", "redis-restart").lost).toBeGreaterThan(0);
    expect(runArch("primary", { ...w, event: "redis-restart", unsaved: 0 }).lost).toBe(0);
    expect(run("primary", "redis-down").failed).toBe(200);
    expect(run("cache", "redis-down").failed).toBe(0);
    expect(run("pg", "pg-down").failed).toBe(200);
    expect(run("cache", "pg-down").failed).toBeGreaterThan(0);
    expect(run("cache", "pg-down").failed).toBeLessThan(200);
  });
  it("walks one request hop by hop", () => {
    const go = (s: FlowState, ...as: FlowAction["type"][]) => as.reduce((x, type) => {
      let t = flowReducer(x, { type } as FlowAction);
      while (t.at < t.legs.length - 1) t = flowReducer(t, { type: "next" });
      return t;
    }, s);
    expect(go(flowStart("cache"), "read").trips).toBe(3);
    expect(go(flowStart("cache"), "read", "read").trips).toBe(1);
    expect(go(flowStart("cache"), "read", "write", "read")).toMatchObject({ trips: 3, pg: 21, redis: 21 });
    expect(go(flowStart("cache"), "read", "outside", "read").answer).toContain("This price is old");
    expect(go(flowStart("cache"), "read", "outside", "expire", "read").answer).toContain("shows 21");
    expect(go(flowStart("primary"), "write")).toMatchObject({ pg: null, redis: 21, trips: 1 });
  });
  it("shows all three versions", () => {
    const a = render(<ArchLab variant="compare" />);
    const before = stat("PostgreSQL queries");
    slide(/Reads/, 10);
    expect(stat("PostgreSQL queries")).not.toBe(before);
    click("Redis only");
    expect(stat("PostgreSQL queries")).toBe("0");
    click(/Show 20 more/);
    expect(screen.getAllByRole("row").length).toBeGreaterThan(20);
    a.unmount();
    const b = render(<ArchLab variant="failure" />);
    expect(text()).toMatch(/50 requests caused \d+ queries in PostgreSQL\. After it/);
    click("PostgreSQL stops");
    expect(text()).toContain("The copies in Redis, until they expire");
    b.unmount();
    render(<ArchLab variant="flow" />);
    click("Read product 7");
    for (let i = 0; i < 5; i++) click("Next step");
    expect(text()).toContain("A miss is slower than having no cache");
    click("Another program changes the price");
    click("Read product 7");
    click("Next step");
    expect(text()).toContain("This price is old");
  });
});
