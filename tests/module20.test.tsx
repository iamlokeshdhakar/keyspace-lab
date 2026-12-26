/** Module 20: replication, step by step as in the lessons. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReplicationLab } from "@/labs/distributed";
import { FULLSYNC, fullSync, neededLimit } from "@/sims/fullsync";

const press = (name: string | RegExp) => fireEvent.click(screen.getAllByRole("button", { name })[0]);
const slide = (name: RegExp, v: number) => fireEvent.change(screen.getByRole("slider", { name }), { target: { value: String(v) } });
const pick = (label: RegExp, v: string) => fireEvent.change(screen.getByRole("combobox", { name: label }), { target: { value: v } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent)[0];
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const step = () => press("100 ms later");

describe("primary and replica", () => {
  it("brings the changes to node-b first", () => {
    render(<ReplicationLab />);
    const node = (id: string) => [...document.querySelectorAll(".node")].find((n) => n.querySelector("b")?.textContent === id)!.textContent!;
    press("Make 3 changes");
    expect(node("node-b")).toContain("(90 bytes behind)");
    press("Next step (0.1 s)");
    expect(node("node-b")).not.toContain("behind");
    expect(node("node-c")).toContain("behind");
    press("Next step (0.1 s)");
    press("Next step (0.1 s)");
    expect(node("node-c")).not.toContain("behind");
  });
});

describe("a full sync", () => {
  it("follows the steps", () => {
    render(<ReplicationLab variant="fullsync" />);
    expect([stat("All together"), stat("Changes that wait in the meantime"), stat("They wait")]).toEqual(["3 minutes", "201 MB", "on the replica"]);
    slide(/^New changes/, 3);
    expect(stat("The primary closes the connection")).toBe("after 3 minutes");
    slide(/^New changes/, 10);
    expect(stat("The primary closes the connection")).toBe("after 51 s");
    press("4 GB");
    expect([stat("The primary closes the connection"), stat("All together")]).toEqual(["no", "4 minutes"]);
    press("Reset");
    press("One, as in Redis 7");
    expect([stat("They wait"), stat("All together")]).toEqual(["on the primary", "never finished"]);
  });
  it("suggests a limit that works", () => {
    expect(Math.round(fullSync({ ...FULLSYNC, changeMb: 3 }).cutAt!)).toBe(167);
    for (const two of [true, false])
      for (const changeMb of [1, 5, 20]) {
        const p = { ...FULLSYNC, two, changeMb };
        const limitMb = neededLimit(p);
        expect(fullSync({ ...p, limitMb, softMb: limitMb / 4 }).cutAt).toBeNull();
      }
    // The challenge: 30 GB, 200 and 150 MB in a second, 4 MB of changes.
    expect(Math.abs(fullSync({ ...FULLSYNC, dataGb: 30, sendMb: 200, loadMb: 150, changeMb: 4 }).waitingMb - 1400)).toBeLessThan(30);
  });
});

describe("read your own change", () => {
  it("gives an old name, and then the new one", () => {
    render(<ReplicationLab variant="lag" />);
    press("Change the name");
    press("Read from the replica");
    expect(text()).toContain('Read from the replica: "Ana 1". That is an old name.');
    for (let i = 0; i < 5; i++) press("10 ms later");
    press("Read from the replica");
    expect(text()).toContain('Read from the replica: "Ana 2".');
    press("Change the name");
    press("Read from the primary");
    expect(text()).toContain('Read from the primary: "Ana 3".');
    press("Change it and WAIT");
    expect(text()).toContain("The answer 1 comes after 100 ms");
    press("Read from the replica");
    expect(stat("Old answers")).toBe("1");
  });
});

describe("wait for the replicas", () => {
  it("answers after 400 ms, and one receipt is not safety forever", () => {
    render(<ReplicationLab variant="wait" />);
    press("SET, then WAIT 1 1000");
    for (let i = 0; i < 3; i++) step();
    expect(stat("Changes with an answer")).toBe("0");
    step();
    expect(text()).toContain("400 msChange 1: WAIT answers (integer) 1.");
    press("Cut the power of replica-a");
    press("Crash the primary");
    press("Let a replica take over");
    expect(stat("Answered, but lost")).toBe("1");
  });
  it("gives up after the time for two replicas, and the change survives", () => {
    render(<ReplicationLab variant="wait" />);
    pick(/^How many replicas/, "2");
    press("SET, then WAIT 2 1000");
    for (let i = 0; i < 10; i++) step();
    expect(text()).toContain("1,000 msChange 1: WAIT answers (integer) 1, because the time is over.");
    press("Crash the primary");
    press("Let a replica take over");
    expect(stat("Answered, but lost")).toBe("0");
  });
  it("keeps a change on the disk of a replica", () => {
    render(<ReplicationLab variant="wait" />);
    press("SET + WAITAOF");
    fireEvent.click(screen.getAllByRole("button", { name: "everysec" })[1]);
    pick(/^Longest wait/, "3000");
    press(/^SET, then WAITAOF 0 1/);
    for (let i = 0; i < 12; i++) step();
    expect(text()).toContain("WAITAOF answers 1) (integer) 0 2) (integer) 1");
    press("Cut the power of replica-a");
    press("Start replica-a again");
    press("Crash the primary");
    press("Let a replica take over");
    expect(stat("Answered, but lost")).toBe("0");
  });
});
