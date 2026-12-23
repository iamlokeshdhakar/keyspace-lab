/** Module 12: each lab does what its lesson says, step by step. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MiniRedis } from "@/engine/redis";
import { ExpirationLab } from "@/labs/memory-pressure";
import { messageDelay } from "@/sims/expiry";

const press = (name: string | RegExp, times = 1) => {
  for (let i = 0; i < times; i++) fireEvent.click(screen.getAllByRole("button", { name })[0]);
};
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent)[0];

describe("end times", () => {
  const run = (...lines: string[]) => {
    const r = new MiniRedis({ now: () => 1_700_000_000_000 });
    const out = lines.map((l) => r.exec(l).reply);
    const last = out[out.length - 1];
    return "v" in last ? Number(last.v) : NaN;
  };
  // Every answer here was read from a Redis 7.0.15 server.
  it("follows NX, XX, GT and LT", () => {
    expect(run("SET a 1 EX 100", "EXPIRE a 50 GT")).toBe(0);
    expect(run("SET a 1 EX 100", "EXPIRE a 500 GT")).toBe(1);
    expect(run("SET a 1 EX 100", "EXPIRE a 20 NX")).toBe(0);
    expect(run("SET b 1", "EXPIRE b 20 GT")).toBe(0);
    expect(run("SET b 1", "EXPIRE b 20 LT")).toBe(1);
  });
  it("knows which commands keep the time", () => {
    expect(run("SET a 1 EX 500", "INCR a", "TTL a")).toBe(500);
    expect(run("SET a 1 EX 500", "RENAME a z", "TTL z")).toBe(500);
    expect(run("HSET h f 1", "EXPIRE h 100", "HSET h g 2", "TTL h")).toBe(100);
    expect(run("SET a 1 EX 500", "SET a 2", "TTL a")).toBe(-1);
    expect(run("SET a 1 EX 500", "SET a 2 KEEPTTL", "TTL a")).toBe(500);
    expect(run("SET a 1 EX 500", "EXPIREAT a 1", "EXISTS a")).toBe(0);
  });
});

describe("the message about an expired key", () => {
  it("is later with more keys, and never later than a read", () => {
    expect(messageDelay(4000, null).average).toBeCloseTo(10, 1);
    expect(messageDelay(100_000, 60)).toEqual({ average: 60, worst: 60 });
  });
  it("shows the three steps of the lesson", () => {
    render(<ExpirationLab variant="message" />);
    const both = () => [stat("On average, the message is late by"), stat("In the worst case, it is late by")];
    expect(both()).toEqual(["3 seconds", "5 seconds"]);
    press("100,000");
    expect(both()).toEqual(["4 minutes", "8 minutes"]);
    press("After 60 seconds");
    expect(both()).toEqual(["60 seconds", "60 seconds"]);
  });
});
