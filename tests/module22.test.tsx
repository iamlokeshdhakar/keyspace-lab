/** Module 22: how a cluster is built, step by step as in the lessons. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GossipLab } from "@/labs/availability/gossip";
import { SlotMigrationLab } from "@/labs/availability/slotmove";
import { ClusterLab } from "@/labs/distributed";
import { ENTRY_BYTES, gossipReducer, gossipWanted, HEADER_BYTES, initGossip } from "@/sims/gossip";
import { contents, DRAIN_TIMEOUT, initMove, moveReducer, type MoveAction, type MoveState } from "@/sims/slotmove";

const press = (name: string | RegExp, n = 1) => {
  for (let i = 0; i < n; i++) fireEvent.click(screen.getAllByRole("button", { name })[0]);
};
const set = (label: string, v: string) =>
  fireEvent.change([...screen.queryAllByRole("combobox", { name: label }), ...screen.queryAllByRole("slider", { name: new RegExp(`^${label}`) })][0], { target: { value: v } });
const stats = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent);
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const said = () => document.querySelectorAll(".panel .log")[0].textContent!;

describe("lesson: a small cluster", () => {
  it("follows the steps", () => {
    render(<ClusterLab variant="stop" />);
    press("Save 10 keys");
    press("Stop A");
    expect(stats("Cluster state")).toEqual(["ok"]);
    expect(text()).toContain("A1Stop A1Primary");
    press("Start A");
    expect(text()).toContain("A: replica of A1");
    press("Stop A1");
    press("Stop A");
    expect(stats("Cluster state")).toEqual(["fail"]);
    const onC = () => screen.getByText("C", { selector: ".node b" }).closest(".node")!.querySelector("button.chip")!;
    fireEvent.click(onC());
    expect(said()).toContain("CLUSTERDOWN The cluster is down");
    fireEvent.click(screen.getByLabelText(/cluster-require-full-coverage/));
    fireEvent.click(onC());
    expect(said()).toContain('answers: "');
  });
});

describe("lesson: MOVED", () => {
  it("follows the steps", () => {
    render(<ClusterLab />);
    press("Save 10 keys");
    press("Read user:1");
    expect(said()).not.toContain("MOVED");
    press("Add a server");
    press("Share the slots equally");
    expect(stats("The client's slot table")).toEqual(["out of date"]);
    press("Read user:2");
    expect(said()).toMatch(/Client to B: GET user:2B answers: \(error\) MOVED \d+ D/);
    press("Read user:2");
    expect(said()).not.toContain("MOVED");
  });
});

describe("lesson: how the servers talk", () => {
  const known = () => stats("Who knows whom")[0];
  it("calculates the size of a message", () => {
    const size = (n: number) => HEADER_BYTES + ENTRY_BYTES * gossipWanted(n);
    expect([6, 100, 1000].map(size)).toEqual([2568, 3296, 12656]);
    expect(size(120)).toBe(3504);
  });
  it("follows the steps", () => {
    render(<GossipLab />);
    press("CLUSTER MEET");
    press("1 second later");
    expect(known()).toBe("2 of 30");
    set("Tell server", "N2");
    set("about server", "N3");
    press("CLUSTER MEET");
    expect(known()).toBe("4 of 30");
    press("1 second later");
    expect(known()).toBe("6 of 30");
    press("Reset");
    press("Introduce all, in a chain");
    press("1 second later", 2);
    expect(known()).not.toBe("30 of 30");
    press("1 second later");
    expect(known()).toBe("30 of 30");
    press("Reset");
    set("Others named in each message", "0");
    press("Introduce all, in a chain");
    press("5 seconds later", 3);
    expect(known()).toBe("10 of 30");
  });
  it("ignores news from strangers", () => {
    const st = initGossip({ n: 4 });
    st.view[0][1].mark = "ok"; // N1 knows N2, but N2 has never heard of N1
    st.view[0][2].mark = "ok";
    const r = gossipReducer(st, { type: "round", times: 5 });
    expect(r.view[1][2].mark).toBe("unknown");
  });
});

describe("lesson: whole slots in one go", () => {
  it("follows the steps", () => {
    render(<SlotMigrationLab />);
    press("Start both moves");
    press("Next step", 5);
    expect(text()).toContain("Clients can't see these keys.");
    press("10 steps", 2);
    expect(stats("Answered with ASK")).toEqual(["10", "0"]);
    expect(stats("Refused, TRYAGAIN")).toEqual(["3", "0"]);
    expect(stats("Changes that had to wait")).toEqual(["0", "1"]);
    expect(stats("Longest wait")).toEqual(["0 steps", "1 step"]);
    press("Reset");
    set("Commands per step", "4");
    set("Commands that change something", "100");
    press("Start both moves");
    press("10 steps", 6);
    expect(text()).toContain("because B never caught up with the new changes");
  });
  it("survives a broken connection on the right side only", () => {
    render(<SlotMigrationLab variant="failure" />);
    press("Break the connection of A and B");
    expect(text()).toContain("it stops with 5 keys on B and 7 on A");
    expect(text()).toContain("B throws away the 5 keys that it had");
    press("10 steps");
    press("Repair the connection");
    press("10 steps", 2);
    expect(text()).toContain("In one go: B has everything.");
    expect(text()).toContain("It stays like this until somebody repairs it.");
    press("redis-cli --cluster fix");
    press("10 steps");
    expect(text()).toContain("CLUSTER SETSLOT gives the slot to B.");
  });
  it("ends with the same data on both sides", () => {
    const go = (s: MoveState, ...as: MoveAction[]) => as.reduce(moveReducer, s);
    for (let rate = 1; rate <= 3; rate++) {
      const s = go(initMove(), { type: "set", p: { rate } }, { type: "start" }, { type: "step", times: 60 });
      expect([s.key.phase, s.atomic.phase]).toEqual(["done", "done"]);
      expect(contents(s.key)).toEqual(contents(s.atomic));
      expect(s.atomic.counts).toMatchObject({ ask: 0, tryagain: 0 });
    }
    const slow = go(initMove(), { type: "set", p: { rate: 4, writes: 100 } }, { type: "start" }, { type: "step", times: DRAIN_TIMEOUT + 15 });
    expect(slow.log.some((l) => l.text.includes("never caught up"))).toBe(true);
  });
});
