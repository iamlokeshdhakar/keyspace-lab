/** Module 16: each view of the network lab does what its lesson says, step by step. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NetworkLab } from "@/labs/performance/network";
import { near } from "@/data/challenges/kit";
import { PERFORMANCE } from "@/data/challenges/performance";
import { pipeline, poolModel, transfer } from "@/sims/network";

const press = (name: string | RegExp, n = 0) => fireEvent.click(screen.getAllByRole("button", { name })[n]);
const slide = (name: RegExp, v: number) => fireEvent.change(screen.getByRole("slider", { name }), { target: { value: String(v) } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent)[0];
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

describe("many commands in one trip", () => {
  it("gives the times of the lesson", () => {
    render(<NetworkLab variant="pipeline" />);
    const t = () => stat("Time for all commands");
    expect(t()).toBe("501 ms");
    expect(stat("Time spent on the way")).toBe("100%");
    press("10");
    expect(t()).toBe("51 ms");
    press("100");
    expect(t()).toBe("6.0 ms");
    press("1,000");
    expect(t()).toBe("1.5 ms");
    expect(text()).toContain("Redis itself needs most of the time");
    press("1");
    press("Another continent");
    expect(t()).toBe("80.0 s");
  });
  it("agrees with the sums in the text and in the challenge", () => {
    expect(pipeline({ n: 100000, depth: 1, rttMs: 0.5, serverUs: 1, replyBytes: 5 }).totalMs).toBeCloseTo(50100, 0);
    const c = PERFORMANCE.find((x) => x.id === "pipeline-trips")!;
    const ms = pipeline({ n: 10000, depth: 50, rttMs: 0.4, serverUs: 2, replyBytes: 5 }).totalMs;
    expect(c.type === "answer" && c.solution).toBe(String(Math.round(ms)));
  });
});

describe("how many connections", () => {
  it("follows the four steps", () => {
    render(<NetworkLab variant="pool" />);
    const t = () => stat("Time for one command");
    expect(stat("Busy connections in each copy")).toBe("1.0");
    slide(/^Connections in each pool/, 1);
    expect(t()).toBe("no end");
    slide(/^Connections in each pool/, 2);
    expect(t()).toBe("0.69 ms");
    slide(/^Connections in each pool/, 3);
    expect(t()).toBe("0.53 ms");
    slide(/^Connections in each pool/, 150);
    expect(stat("Refused, because the limit is 10,000")).toBe("5,000");
    press("A new connection for each command");
    expect(t()).toBe("1.0 ms");
    press("One shared connection");
    expect(stat("Connections that Redis has to hold")).toBe("100");
  });
  it("knows the example with 60 copies", () => {
    const r = poolModel({ apps: 60, pool: 200, rps: 2000, rttMs: 0.5, serverMs: 0, maxclients: 10000, perRequest: false });
    expect([r.connections, r.refused, r.busy]).toEqual([12000, 2000, 1]);
  });
});

describe("big answers", () => {
  it("fills the line", () => {
    render(<NetworkLab variant="size" />);
    press("1 MB");
    expect(stat("How full the network is")).toBe("80%");
    expect(stat("Time until the answer is there")).toBe("8.5 ms");
    slide(/^Answers in a second/, 200);
    expect(stat("How full the network is")).toBe("more than full");
    press("10 Gbit/s");
    expect(stat("How full the network is")).toBe("16%");
  });
  it("has the numbers of the table and the challenge", () => {
    const t = (kb: number) => transfer({ kb, mbit: 1000, rttMs: 0.5, perSec: 100 });
    expect([1, 100, 1000, 10000].map((k) => t(k).sendMs)).toEqual([0.008, 0.8, 8, 80]);
    expect(near(80, 1)(String(transfer({ kb: 200, mbit: 1000, rttMs: 0.5, perSec: 500 }).lineShare * 100))).toBe(true);
  });
});

describe("a slow client", () => {
  const run = () => {
    for (let i = 0; i < 20 && stat("Connection") === "open"; i++) press("10 seconds later");
  };
  it("closes a listener at the hard limit", () => {
    render(<NetworkLab variant="buffers" />);
    run();
    expect([stat("Clock"), stat("Connection")]).toEqual(["32 s", "closed by Redis"]);
    press("Connect again");
    slide(/^Redis has to send/, 2.5);
    run();
    expect(stat("Clock")).toBe("64 s");
    expect(text()).toContain("16 sMore than the soft limit of 8 MB");
    press("Connect again");
    slide(/^The client reads/, 2.5);
    run();
    expect([stat("Connection"), stat("Waiting in the output buffer")]).toEqual(["open", "0 MB"]);
  });
  it("needs maxmemory-clients for a normal client", () => {
    render(<NetworkLab variant="buffers" />);
    press("A normal client");
    run();
    expect(stat("Connection")).toBe("open");
    press("Connect again");
    press("100 MB");
    run();
    expect(stat("Connection")).toBe("closed by Redis");
    expect(text()).toContain("maxmemory-clients allows 100");
  });
});

describe("workers that wait", () => {
  it("serves the one that has waited longest", () => {
    render(<NetworkLab variant="blocking" />);
    press("BLPOP jobs 0", 1);
    press("BLPOP jobs 0", 0);
    press("Add one job");
    expect(text()).toContain("worker-2 waited longest and gets job:1");
    press("Add and remove a job in a transaction");
    expect(stat("Workers that wait")).toBe("worker-1");
  });
  it("answers (nil) when the time is over", () => {
    render(<NetworkLab variant="blocking" />);
    press("5 seconds");
    press("BLPOP jobs 5");
    for (let i = 0; i < 5; i++) press("1 second later");
    expect(text()).toContain("Last answer: (nil)");
  });
});

describe("a copy in the program", () => {
  const stale = () => stat("Copies that are out of date");
  it("sends one message for two changes, and keeps three notes", () => {
    render(<NetworkLab variant="tracking" />);
    press("app-1 reads user:1");
    press("app-1 reads user:1");
    expect(stat("Reads from the own copy")).toBe("1");
    press("app-2 changes user:1");
    press("app-2 changes user:1");
    expect([stat("Messages from Redis"), stale()]).toEqual(["1", "0"]);
    for (const k of ["user:1", "user:2", "user:3", "cart:1"]) {
      press(k);
      press(`app-1 reads ${k}`);
    }
    expect(text()).toContain("Redis tells app-1 that user:1 is out of date, because its list of notes is full");
  });
  it("shows both traps", () => {
    render(<NetworkLab variant="tracking" />);
    press("with NOLOOP");
    press("app-1 reads user:1");
    press("app-1 changes user:1");
    press("app-2 changes user:1");
    expect(stale()).toBe("1");
    press("On two connections");
    expect(text()).toContain("app-1 keeps the old value v1");
    press("Yes");
    expect(text()).toContain("app-1 keeps no old value");
  });
});
