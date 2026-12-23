/** Module 18: the calculated benchmark, the waiting line, the slow log and HOTKEYS, as in the lessons. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WorkloadLab } from "@/labs/performance/workload";
import { BENCH_DEFAULT, runBench } from "@/sims/bench";
import { DEFAULT_QUEUE, md1WaitUs, runHotkeys, runQueue, DEFAULT_HOT, BIG_KEY, sizeLabel, trimArgs } from "@/sims/workload";

const press = (name: string | RegExp, n = 0) => fireEvent.click(screen.getAllByRole("button", { name })[n]);
const slide = (name: RegExp, v: number) => fireEvent.change(screen.getByRole("slider", { name }), { target: { value: String(v) } });
const pick = (label: RegExp, v: string) => fireEvent.change(screen.getByRole("combobox", { name: label }), { target: { value: v } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent)[0];
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const rows = () => [...document.querySelectorAll("tbody tr")].map((r) => [...r.querySelectorAll("td")].map((c) => c.textContent));

describe("waiting in front of Redis", () => {
  it("has the numbers of the table", () => {
    const at = (rate: number) => runQueue({ ...DEFAULT_QUEUE, rate }).intended;
    expect([20000, 40000, 45000, 47000].map((r) => [Math.round(at(r).p50), Math.round(at(r).p99)])).toEqual([[120, 170], [147, 313], [182, 521], [230, 871]]);
    expect(at(50000).p99 / 1000).toBeCloseTo(3.8, 1);
    expect(runQueue(DEFAULT_QUEUE).meanWaitUs).toBeCloseTo(md1WaitUs(20000, 20), 0);
  });
  it("shows what the test program leaves out", () => {
    render(<WorkloadLab variant="latency" />);
    slide(/^Slow commands/, 0.2);
    expect([stat("Average"), stat("p99")]).toEqual(["2.7 ms", "20 ms"]);
    press(/^A test program/);
    expect(rows().map((r) => r[3])).toEqual(["9.2 ms", "20 ms"]);
  });
});

describe("the calculated benchmark", () => {
  it("is close to what was measured", () => {
    // One connection on the same computer: 30,395 in a second were measured, with 26 µs between two commands.
    expect(runBench({ ...BENCH_DEFAULT, rttUs: 26 }).perSec / 30395).toBeCloseTo(1, 1);
    // 16 commands in one trip and no network limit: 1,763,668 were measured.
    const p16 = runBench({ ...BENCH_DEFAULT, clients: 50, pipeline: 16, rttUs: 26, bytes: 5, mbit: 1e6 }).perSec / 1763668;
    expect(Math.abs(p16 - 1)).toBeLessThan(0.1);
  });
  it("follows the steps", () => {
    render(<WorkloadLab variant="bench" />);
    const n = () => Number(stat("Commands in a second")!.replace(/,/g, ""));
    slide(/^Connections/, 10);
    const ten = n();
    slide(/^Connections/, 20);
    expect(n() / ten).toBeGreaterThan(1.9);
    expect(stat("p50")).toBe("208 µs");
    slide(/^Connections/, 50);
    const fifty = n();
    expect(text()).toContain("The main thread is full.");
    slide(/^Connections/, 200);
    expect(n() / fifty).toBeCloseTo(1, 2);
    expect(stat("p50")).toBe("1.3 ms");
    slide(/^Connections/, 1);
    expect(n()).toBeLessThan(4900);
    press("100");
    expect(Math.abs(n() - 290000)).toBeLessThan(6000);
    press("1");
    slide(/^Connections/, 50);
    press("10 KB");
    expect(text()).toContain("The network is full.");
  });
  it("finds the full part", () => {
    const f = (x: object) => runBench({ ...BENCH_DEFAULT, clients: 50, ...x });
    expect([Math.round(f({ cpu: 2 }).perSec / 1000), f({}).limit]).toEqual([239, "thread"]);
    expect([f({ cmd: "hgetall" }).limit, f({ cmd: "hgetall", mbit: 10000 }).limit]).toEqual(["line", "thread"]);
    expect(Math.round(f({ cmd: "hgetall", mbit: 10000 }).perSec / 1000)).toBe(10);
    expect([f({ rttUs: 2000 }).limit, Math.round(f({ rttUs: 2000 }).perSec / 1000)]).toEqual(["way", 25]);
  });
});

describe("the slow log", () => {
  it("writes down what the lesson says", () => {
    render(<WorkloadLab variant="slowlog" />);
    press(/^GET user:1/);
    press(/^HGETALL catalog/);
    press(/^BLPOP jobs/);
    expect(rows().map((r) => [r[1], r[2]])).toEqual([["40,000", "HGETALL catalog"]]);
    press("Other programs take 30 ms away");
    press(/^GET user:1/);
    expect(rows()[0]).toEqual(["1", "30,002", "GET user:1", "2", "2"]);
    press("Works only for Redis");
    pick(/^slowlog-log-slower-than/, "0");
    for (let i = 0; i < 3; i++) press(/^GET user:1/);
    expect(rows().length).toBe(5);
  });
  it("keeps 32 parts of a command", () => {
    const t = trimArgs(["SADD", "tags", ...Array.from({ length: 40 }, (_, i) => `m${i}`)]);
    expect([t.length, t[31]]).toEqual([32, "... (11 more arguments)"]);
  });
});

describe("the keys that cost the most", () => {
  it("puts the big key first, for time and for the network", () => {
    for (const metric of ["CPU", "NET"] as const) expect(runHotkeys({ ...DEFAULT_HOT, metric }).reported[0].key).toBe(BIG_KEY);
    const r = runHotkeys(DEFAULT_HOT);
    const big = r.truth[0];
    expect(big.calls / DEFAULT_HOT.commands).toBeLessThan(0.0015);
    expect(big.cpu / r.allUs).toBeGreaterThan(0.6);
  });
  it("counts about a hundredth with SAMPLE 100", () => {
    render(<WorkloadLab variant="hotkeys" />);
    pick(/^SAMPLE/, "100");
    expect(text()).toMatch(/So multiply each number by 100|Redis counted only 1 of 100 commands/);
    expect([sizeLabel(300), sizeLabel(50000), sizeLabel(1500)]).toEqual(["256", "32K", "1K"]);
  });
});
