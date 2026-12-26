/** Module 23: failures in a cluster, step by step as in the lessons. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GossipLab } from "@/labs/availability/gossip";
import { PartitionLab } from "@/labs/availability/partition";
import { electionDelay, finalOwner, initPartition, maxDataAge, missingWrites, partitionReducer, PDEFAULTS, quorum, type PartitionAction, type PParams } from "@/sims/partition";

const press = (name: string | RegExp, n = 1) => {
  for (let i = 0; i < n; i++) fireEvent.click(screen.getAllByRole("button", { name })[0]);
};
const slide = (label: string, v: number) => fireEvent.change(screen.getAllByRole("slider", { name: new RegExp(`^${label}`) })[0], { target: { value: String(v) } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent)[0];
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const card = (id: string) => [...document.querySelectorAll(".node")].find((n) => n.querySelector("b")?.textContent === id)!.textContent!;

describe("the rules of a cluster in trouble", () => {
  const play = (p: Partial<PParams>, ...as: PartitionAction[]) => as.reduce(partitionReducer, initPartition({ ...PDEFAULTS, ...p }));
  const wait = (s: number): PartitionAction => ({ type: "run", ms: s * 1000 });
  it("use the numbers of the source", () => {
    expect([3, 4, 5, 6, 7].map(quorum)).toEqual([2, 3, 3, 4, 4]);
    expect(electionDelay(0, 0)).toBe(500);
    expect(electionDelay(2, 0)).toBe(2500);
    expect(maxDataAge(30_000, 10)).toBe(310_000);
    expect(maxDataAge(30_000, 0)).toBe(Infinity);
  });
  it("replace a primary after the waiting time and about a second", () => {
    let s = play({ timeout: 5 }, wait(4), { type: "stop", id: "A" }, wait(5));
    expect(finalOwner(s, 0)).toBe("A");
    s = partitionReducer(s, wait(3));
    expect(finalOwner(s, 0)).toBe("A1");
  });
  it("don't take a replica whose data is too old, unless the factor is 0", () => {
    const late = (validity: number) => play({ timeout: 2, validity }, wait(2), { type: "stop", id: "A" }, { type: "stop", id: "B" }, wait(20), { type: "stop", id: "B" }, wait(6));
    expect(finalOwner(late(1), 0)).toBe("A");
    expect(finalOwner(late(0), 0)).toBe("A1");
  });
  it("lose only as much as the waiting time allows", () => {
    for (const timeout of [2, 5, 10]) {
      const n = missingWrites(play({ timeout }, wait(4), { type: "cutZone", zone: 0 }, wait(30)));
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThanOrEqual(timeout + 2);
    }
  });
});

describe("lesson: which server is down", () => {
  it("follows the steps", () => {
    render(<GossipLab variant="pfail" />);
    press("5 seconds later");
    press("Stop N3");
    let n = 0;
    for (; stat("Servers that suspect it") === "0" && n < 20; n++) press("1 second later");
    expect(n).toBe(12);
    press("5 seconds later");
    expect(stat("Servers that say it is down")).toBe("5");
    expect(text()).toContain("N1 counts 4 of 6 primaries that say N3 is down.");
    press("Reset");
    for (const id of ["N5", "N4", "N3"]) {
      fireEvent.change(screen.getByRole("combobox", { name: "Server to stop" }), { target: { value: id } });
      press(`Stop ${id}`);
    }
    press("5 seconds later", 6);
    expect(stat("Servers that suspect it")).toBe("3");
    expect(stat("Servers that say it is down")).toBe("0");
  });
});

describe("lesson: a replica takes over", () => {
  it("follows the steps", () => {
    render(<PartitionLab variant="election" />);
    press("1 second later", 4);
    expect(card("A1")).toContain("0 changes");
    expect(card("A2")).toContain("3 changes");
    press("Stop A");
    press("10 seconds later");
    const delay = (id: string) => Number(text().match(new RegExp(`${id} waits ([\\d,]+) ms`))![1].replace(",", ""));
    expect(delay("A1") - delay("A2")).toBe(1000);
    expect(text()).toContain("A2 wins round 4 with 2 of 3 votes. It takes the slots of A.");
    press("Start A");
    press("1 second later");
    expect(text()).toContain("A hears that A2 has its slots now. It becomes a replica and throws away 1 change.");
    press("Reset");
    press("Stop A");
    press("Stop B");
    press("10 seconds later");
    expect(text()).toContain("Only 1 of 3 primaries can be reached");
    expect(text()).not.toContain("wins round");
  });
});

describe("lesson: when it stops answering", () => {
  it("follows the steps", () => {
    render(<PartitionLab variant="coverage" />);
    press("Stop room 2");
    press("10 seconds later");
    expect(stat("Cluster")).toBe("fail, 2 of 3 primaries");
    fireEvent.click(screen.getByLabelText("Stop everything if a slot has no server"));
    press("1 second later");
    expect(stat("Cluster")).toBe("ok, 2 of 3 primaries");
    expect(text()).toContain("The slots of B have no server. The other slots go on working.");
    press("Reset");
    fireEvent.click(screen.getByLabelText("Stop everything if a slot has no server"));
    press("In another room");
    press("Stop room 2");
    press("10 seconds later");
    expect(stat("Cluster")).toBe("ok, 3 of 3 primaries");
    slide("Number of primaries", 4);
    press("Stop room 1");
    press("10 seconds later");
    expect(stat("Cluster")).toBe("fail, 2 of 4 primaries");
    slide("Number of primaries", 5);
    press("Stop room 1");
    press("10 seconds later");
    expect(stat("Cluster")).toBe("ok, 5 of 5 primaries");
  });
});

describe("lesson: what a cluster doesn't promise", () => {
  it("follows the steps", () => {
    render(<PartitionLab />);
    press("1 second later", 3);
    press("Cut off room 1");
    press("10 seconds later");
    expect(stat("Connected side")).toBe("ok, 3 of 3 primaries");
    expect(stat("Cut-off side")).toBe("fail, 1 of 3 primaries");
    expect(stat("OK, but lost")).toBe("6");
    press("Repair the network");
    press("1 second later");
    expect(text()).toContain("A hears that A1 has its slots now. It becomes a replica and throws away 6 changes.");
    press("Reset");
    slide("Silence until", 2);
    press("1 second later", 3);
    press("Cut off room 1");
    press("10 seconds later");
    expect(stat("OK, but lost")).toBe("3");
  });
});
