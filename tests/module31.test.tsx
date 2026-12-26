/** Module 31: distributed locks, step by step as in the lessons. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LockLab } from "@/labs/performance/lock";
import { believes, drift, holding, initLock, lockReducer, NODE_MS, quorum, type LockAction, type LockState } from "@/sims/lock";

const click = (name: string | RegExp, n = 1) => {
  for (let i = 0; i < n; i++) fireEvent.click(screen.getAllByRole("button", { name })[0]);
};
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find(Boolean);
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const run = (s: LockState, xs: LockAction[]) => xs.reduce(lockReducer, s);
const failed = () => Number(stat("Times that the lock failed"));

describe("the model", () => {
  it("renews only its own lock", () => {
    const s = run(initLock("basic"), [{ type: "acquire", who: "A" }, { type: "tick", ms: 8000 }, { type: "extend", who: "A" }, { type: "tick", ms: 8000 }]);
    expect(holding(s, "A")).toBe(1);
    const late = run(initLock("basic"), [{ type: "acquire", who: "A" }, { type: "tick", ms: 11000 }, { type: "extend", who: "A" }]);
    expect(late.clients.A.token).toBeNull();
  });
  it("never gives the lock twice, as long as nobody sleeps, clocks run and servers remember", () => {
    const all: LockAction[] = [{ type: "acquire", who: "A" }, { type: "acquire", who: "B" }, { type: "release", who: "A" }, { type: "extend", who: "B" }, { type: "tick", ms: 5000 }, { type: "node", i: 0, op: "stop" }, { type: "node", i: 0, op: "start" }];
    for (const v of ["basic", "redlock"] as const)
      for (let n = 0; n < 7 ** 5; n++) {
        let s: LockState = { ...initLock(v), release: "delex" };
        for (let i = 0, x = n; i < 5; i++, x = Math.floor(x / 7)) s = lockReducer(s, all[x % 7]);
        expect(s.violations).toBe(0);
        expect(believes(s, "A") && believes(s, "B")).toBe(false);
      }
  });
  it("calculates how long a lock counts", () => {
    const s = run(initLock("redlock"), [{ type: "acquire", who: "A" }]);
    expect(s.clients.A.validUntil - s.t).toBe(10000 - NODE_MS - drift(10000));
    expect([10000 - NODE_MS - drift(10000), quorum(s)]).toEqual([9893, 3]);
  });
});

describe("lesson: SET NX and safe release", () => {
  const sleep = () => {
    click("A: take the lock");
    click("A: stand still");
    click("Wait 5 seconds", 2);
    click("B: take the lock");
    click("A: go on");
    click("A: write");
    click("A: give it back");
  };
  it("does what the steps say", () => {
    render(<LockLab variant="basic" />);
    click("A: take the lock");
    click("B: take the lock");
    expect(text()).toContain("B: SET lock b-1 NX PX 10000 gives (nil).");
    click("A: give it back");
    click("B: take the lock");
    expect(text()).toContain("B has the lock.");
    click("Reset");
    sleep();
    expect(text()).toContain("This was the lock of somebody else.");
    expect(failed()).toBe(3);
    click("Reset");
    click("With DELEX and IFEQ");
    sleep();
    expect(text()).toContain("It was no longer the lock of A, so nothing was deleted.");
    expect(failed()).toBe(2);
  });
});

describe("lesson: leases, pauses and fencing tokens", () => {
  const late = () => {
    click("A: take the lock");
    click("A: stand still");
    click("Wait 5 seconds", 2);
    click("B: take the lock");
    click("B: write");
    click("A: go on");
    click("A: write");
  };
  it("does what the steps say", () => {
    render(<LockLab variant="fencing" />);
    late();
    expect(text()).toContain("A writes with number 34. The storage has seen 35 already, so it refuses.");
    expect(text()).toContain("It has: report of B");
    click("Reset");
    click("It takes everything");
    late();
    expect(text()).toContain("It has: report of A");
  });
});

describe("lesson: Redlock", () => {
  const three = () => {
    click("Cut off server 4");
    click("Cut off server 5");
    click("A: take the lock");
    click("Connect server 4");
    click("Connect server 5");
  };
  it("does what the steps say", () => {
    render(<LockLab variant="redlock" />);
    click("A: take the lock");
    expect(text()).toContain("10,000 - 5 - 102 = 9,893 ms");
    click("Reset");
    three();
    expect(text()).toContain("3 of 5 servers said OK");
    click("Clock of server 3 jumps");
    click("Wait 1 second", 3);
    click("B: take the lock");
    expect(text()).toContain("But A thinks that it has the lock, too.");
    click("Reset");
    three();
    click("Restart server 3");
    click("B: take the lock");
    expect(failed()).toBe(1);
    click("Reset");
    click("Waits until old locks are over");
    three();
    click("Restart server 3");
    click("B: take the lock");
    expect(text()).toContain("B got 2 of 5.");
    expect(failed()).toBe(0);
    click("Reset");
    click("A: take the lock");
    click("A: stand still");
    click("Wait 5 seconds", 2);
    click("B: take the lock");
    click("A: go on");
    click("A: write");
    expect(text()).toContain("But it doesn't have the lock any more.");
  });
});
