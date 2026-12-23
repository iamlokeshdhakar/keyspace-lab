/** Module 25: transactions, step by step as in the lessons. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TransactionsLab } from "@/labs/programming/transactions";
import { aofCommands, audit, guaranteeReducer, initGuarantee, initRace, loadAof, raceReducer, runTransfer, type GuaranteeAction, type Plan, type Who } from "@/sims/transactions";

const press = (name: string | RegExp, n = 1) => {
  for (let i = 0; i < n; i++) fireEvent.click(screen.getAllByRole("button", { name })[0]);
};
const slide = (label: string, v: number) => fireEvent.change(screen.getAllByRole("slider", { name: new RegExp(`^${label}`) })[0], { target: { value: String(v) } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find(Boolean);
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const lines = () => document.querySelectorAll(".panel .log li").length;

describe("two programs and one balance", () => {
  const race = (plan: Plan, order: string, a = 80, b = 50) => [...order].reduce((s, who) => raceReducer(s, { type: "step", who: who as Who }), initRace(plan, a, b));
  const turns = "AB".repeat(12);
  it("lose money without a check at the end, with or without MULTI", () => {
    for (const plan of ["naive", "multi"] as const) {
      expect(audit(race(plan, turns))).toMatchObject({ paid: 130, done: true });
      expect(audit(race(plan, turns)).missing).not.toBe(0);
    }
  });
  it("never lose money with WATCH, IFEQ or a script, in any order", () => {
    const orders = Array.from({ length: 256 }, (_, n) => Array.from({ length: 8 }, (_, i) => ((n >> i) & 1 ? "A" : "B")).join("") + turns);
    for (const plan of ["watch", "ifeq", "script"] as const)
      for (const order of orders) {
        const s = race(plan, order);
        expect(audit(s)).toMatchObject({ missing: 0, done: true });
        expect(s.balance).toBeGreaterThanOrEqual(0);
      }
  });
});

describe("mistakes and a crash", () => {
  it("leave nothing or the rest, as on a real server", () => {
    expect(runTransfer("none")).toMatchObject({ alice: "70", bob: "130" });
    expect(runTransfer("arity")).toMatchObject({ alice: "100", bob: "100" });
    expect(runTransfer("type")).toMatchObject({ alice: "70", bob: "a list" });
  });
  it("cut the log where 7.0.15 cut it", () => {
    const { file } = runTransfer("none");
    expect(file.length).toBe(184);
    expect(aofCommands(file).map((c) => c.from)).toEqual([0, 23, 56, 87, 102, 137, 170]);
    expect(loadAof(file.slice(0, 170)).file.length).toBe(87);
    expect(loadAof(file.slice(0, 164)).file.length).toBe(137);
    for (const lost of [14, 20, 40, 60, 70, 97]) expect(loadAof(file.slice(0, 184 - lost)).data).toEqual({ alice: "100", bob: "100" });
    expect(loadAof(file.slice(0, 160), false).started).toBe(false);
  });
  it("can lose a later change, as we saw on a server", () => {
    const steps: GuaranteeAction[] = [{ type: "run", problem: "none" }, { type: "crash", lost: 20 }, { type: "restart" }, { type: "write" }, { type: "crash", lost: 0 }, { type: "restart" }];
    expect(steps.reduce(guaranteeReducer, initGuarantee()).data).toEqual({ alice: "100", bob: "100" });
  });
});

describe("lesson: MULTI and EXEC", () => {
  it("follows the steps", () => {
    render(<TransactionsLab variant="guarantees" />);
    press("Move 30 from alice to bob");
    expect([stat("alice"), stat("bob")]).toEqual(["70", "130"]);
    press("A command is incomplete");
    press("Move 30 from alice to bob");
    expect(text()).toContain("EXECABORT");
    expect(stat("alice")).toBe("100");
    press("bob is a list");
    press("Move 30 from alice to bob");
    expect(text()).toContain("WRONGTYPE");
    expect(stat("alice")).toBe("70");
  });
});

describe("lesson: WATCH", () => {
  it("follows the steps", () => {
    render(<TransactionsLab />);
    press("A sends GET balance");
    press("B sends GET balance");
    press("Finish A");
    press("Finish B");
    expect([stat("Money given out"), stat("Balance in Redis")]).toEqual(["130", "50"]);
    press("MULTI alone");
    press("A and B in turns, to the end");
    expect(stat("Money given out")).toBe("130");
    press("WATCH");
    press("A sends WATCH balance");
    press("A sends GET balance");
    press("Finish B");
    press("A sends MULTI");
    press(/^A sends SET/);
    press("A sends EXEC");
    expect(text()).toContain("EXEC: (nil)");
    press("Finish A");
    expect(text()).toContain("refused, not enough money");
    slide("A wants", 50);
    slide("B wants", 50);
    press("A and B in turns, to the end");
    expect([stat("Money given out"), stat("Balance in Redis"), stat("Tries of both")]).toEqual(["100", "0", "3"]);
  });
});

describe("lesson: one script", () => {
  it("follows the steps", () => {
    render(<TransactionsLab />);
    press("WATCH");
    press("A and B in turns, to the end");
    expect(lines()).toBe(12);
    press("One script");
    press("A and B in turns, to the end");
    expect(lines()).toBe(2);
    expect(text()).toContain("Correct. Every payment is in the balance.");
  });
});

describe("lesson: what a transaction promises", () => {
  it("follows the steps", () => {
    render(<TransactionsLab variant="guarantees" />);
    const crash = (n: number) => {
      slide("Bytes that don't reach", n);
      press("Cut the power");
      press("Start again");
    };
    press("Move 30 from alice to bob");
    crash(14);
    expect([stat("alice"), stat("bob")]).toEqual(["100", "100"]);
    press("Move 30 from alice to bob");
    crash(0);
    expect([stat("alice"), stat("bob")]).toEqual(["70", "130"]);
    press("Move 30 from alice to bob");
    crash(20);
    expect(text()).toContain("But the log still ends inside a MULTI.");
    press("SET later 1");
    expect(stat("later")).toBe("1");
    crash(0);
    expect(stat("later")).toBe("not set");
  });
});
