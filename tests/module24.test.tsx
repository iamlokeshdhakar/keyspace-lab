/** Module 24: growing, step by step as in the lessons. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GrowthLab } from "@/labs/availability/growth";
import { plan, PRESETS, shardsNeeded } from "@/sims/growth";
import { counts, KEYS, moved, owners } from "@/sims/keyshare";
import { initShop, look } from "@/sims/shop";

const press = (name: string | RegExp, n = 1) => {
  for (let i = 0; i < n; i++) fireEvent.click(screen.getAllByRole("button", { name })[0]);
};
const slide = (label: string, v: number) => fireEvent.change(screen.getAllByRole("slider", { name: new RegExp(`^${label}`) })[0], { target: { value: String(v) } });
const stat = (label: string | RegExp) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent)[0];
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const bar = (name: string) => Number(screen.getAllByRole("img", { name: new RegExp(`^${name}`) })[0].getAttribute("aria-label")!.match(/(\d+)%/)![1]);

describe("the arithmetic", () => {
  it("adds up", () => {
    const s = { ...PRESETS.capacity, ops: 260, data: 40, value: 1000, headroom: 50, ram: 32, cpu: 100, net: 10, replicas: 0 };
    const [mem, cpu, net] = plan(s).uses.map((u) => u.used);
    expect(mem).toBeCloseTo(60 / 32);
    expect(cpu).toBeCloseTo(2.6);
    expect(net).toBeLessThan(0.21);
    expect(shardsNeeded(s)).toBe(3);
  });
  it("lets every replica repeat every change", () => {
    const at = (reads: number, replicas: number) => plan({ ...PRESETS.replicas, readReplicas: true, reads, replicas });
    expect([1, 2, 3].map((r) => Math.round(at(90, r).primary * 1000))).toEqual([99_000, 72_000, 58_500]);
    expect(at(0, 3).primary).toBe(PRESETS.replicas.ops);
    expect(at(0, 3).replica).toBe(at(0, 1).replica);
  });
  it("moves few keys on a ring and with slots, and most of them with division", () => {
    expect([moved("modulo", 4, 5), moved("ring", 4, 5), moved("slots", 4, 5)]).toEqual([793, 207, 203]);
    expect([moved("modulo", 9, 10), moved("ring", 9, 10), moved("slots", 9, 10)]).toEqual([894, 86, 100]);
    for (const way of ["modulo", "ring", "slots"] as const) {
      const c = counts(owners(way, 5), 5);
      expect(c.reduce((a, b) => a + b)).toBe(KEYS);
      expect(Math.max(...c)).toBeLessThan(1.3 * Math.min(...c));
    }
  });
  it("lets the line grow without end when a main thread is full", () => {
    expect(look({ ...initShop(), month: 5, ram: 128 }).latency).toBe(Infinity);
    expect(look(initShop()).latency).toBeCloseTo(512.5);
  });
});

describe("lesson: a bigger server, or more", () => {
  it("follows the steps", () => {
    render(<GrowthLab variant="shop" />);
    const red = () => text().includes("too small. Redis has to") || text().includes("The main thread is full.");
    expect(stat("If a server breaks")).toBe("the shop stops");
    press("One more replica");
    expect(stat("If a server breaks")).toBe("a replica takes over");
    press("Next month");
    expect(red()).toBe(false);
    press("Next month");
    expect([red(), bar("Memory") > 100]).toEqual([true, true]);
    press("Twice the memory");
    expect(red()).toBe(false);
    press("Next month", 2);
    expect([bar("Memory") > 100, bar("Main thread") > 100]).toEqual([true, true]);
    const before = bar("Main thread");
    press("Twice the memory");
    expect(bar("Main thread")).toBe(before);
    press("Read from replicas, too");
    expect(red()).toBe(false);
    press("Next month");
    expect([bar("Memory") > 100, bar("Main thread") > 100]).toEqual([true, false]);
    press("Twice the memory");
    press("Next month");
    expect([bar("Memory") > 100, bar("Main thread") > 100]).toEqual([false, true]);
    press("One more replica");
    expect(red()).toBe(false);
    press("Next month");
    expect(text()).toContain("Month 8.");
    expect([bar("Memory") > 100, bar("Main thread") > 100]).toEqual([true, true]);
    press("Change to a cluster");
    expect(red()).toBe(false);
    expect(stat("Servers to pay for")).toBe("9");
  });
});

describe("lesson: what is full first", () => {
  it("follows the steps", () => {
    render(<GrowthLab />);
    expect(bar("Memory")).toBe(188);
    slide("Free memory", 0);
    expect(bar("Memory")).toBe(125);
    press("Reset");
    press("Twice as many primaries");
    expect(text()).toContain("It fits.");
    press("Everything doubles");
    expect(bar("Memory")).toBe(188);
    press("Reset");
    slide("Primaries", 2);
    slide("Its network", 1);
    slide("Size of one value", 5000);
    expect(bar("Network")).toBe(120);
    expect(stat("Full first")).toBe("Network");
    press("Reset");
    slide("Primaries", 4);
    slide("Data", 1);
    expect(bar("Memory")).toBe(1);
    expect(stat("Servers")).toBe("8");
  });
});

describe("lesson: read from replicas", () => {
  it("follows the steps", () => {
    render(<GrowthLab variant="replicas" />);
    press("Replicas, too");
    expect(bar("Main thread")).toBe(99);
    slide("Replicas for each primary", 2);
    expect(stat("The busiest primary runs")).toBe("72k in a second");
    slide("Replicas for each primary", 3);
    expect(stat("The busiest primary runs")).toBe("59k in a second");
    slide("How many of them read", 50);
    expect(bar("Main thread")).toBe(113);
    slide("How many of them read", 0);
    expect(bar("Main thread")).toBe(180);
    slide("How many of them read", 90);
    slide("Data", 40);
    expect(bar("Memory")).toBe(188);
  });
});

describe("lesson: share the keys without a cluster", () => {
  it("follows the steps", () => {
    render(<GrowthLab variant="share" />);
    expect(stat("Keys that move for server 5")).toBe("793 of 1,000");
    press("A ring");
    expect(stat("Keys that move for server 5")).toBe("207 of 1,000");
    press("Slots, as in a cluster");
    expect(stat("Keys that move for server 5")).toBe("203 of 1,000");
    slide("Number of servers", 10);
    slide("Copies of the program", 200);
    slide("Connections to each server", 50);
    expect(stat("Open connections on each server")).toBe("10,000");
    slide("Number of servers", 12);
    expect(stat("Open connections on each server")).toBe("10,000");
  });
});

describe("lesson: when more servers don't help", () => {
  it("follows the steps", () => {
    render(<GrowthLab variant="hotkey" />);
    expect(bar("Main thread")).toBe(165);
    press("Twice as many primaries", 2);
    expect(bar("Main thread")).toBe(131);
    expect(stat("Servers")).toBe("32");
    press("Reset");
    slide("Busy key: answered", 90);
    expect(bar("Main thread")).toBe(68);
    press("Reset");
    slide("Busy key: stored", 4);
    expect(bar("Main thread")).toBe(84);
    slide("Busy key: stored", 8);
    expect(bar("Main thread")).toBe(96);
    slide("How many of them read", 20);
    expect(bar("Main thread")).toBe(243);
  });
});
