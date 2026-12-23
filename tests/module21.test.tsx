/** Module 21: Sentinel, step by step as in the lessons. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SentinelLab } from "@/labs/availability/sentinel";
import { DEFAULTS, initSentinel, lostWrites, official, pickReplica, sentinelReducer, votesNeeded, type Params, type SentinelAction } from "@/sims/sentinel";

const press = (name: string | RegExp, n = 1) => {
  for (let i = 0; i < n; i++) fireEvent.click(screen.getAllByRole("button", { name })[0]);
};
const set = (label: string, v: string) =>
  fireEvent.change([...screen.queryAllByRole("combobox", { name: label }), ...screen.queryAllByRole("slider", { name: new RegExp(`^${label}`) })][0], { target: { value: v } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent)[0];
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

describe("the rules of the Sentinels", () => {
  const play = (p: Partial<Params>, ...as: SentinelAction[]) => as.reduce(sentinelReducer, initSentinel({ ...DEFAULTS, ...p }));
  const wait = (s: number): SentinelAction => ({ type: "run", ms: s * 1000 });
  it("choose by priority, then data, then ID, and never take priority 0", () => {
    const r = (id: string, priority: number, offset: number, usable = true) => ({ id, priority, offset, usable });
    expect(pickReplica([r("a", 100, 900), r("b", 10, 100)])).toBe("b");
    expect(pickReplica([r("a", 100, 900), r("b", 100, 901)])).toBe("b");
    expect(pickReplica([r("b", 100, 900), r("a", 100, 900)])).toBe("a");
    expect(pickReplica([r("a", 0, 900), r("b", 100, 5, false)])).toBeNull();
  });
  it("wait first, and then promote one replica", () => {
    let s = play({ downAfter: 5 }, wait(3), { type: "kill", id: "R1" }, wait(5));
    expect(s.sentinels.some((x) => x.sdown)).toBe(false);
    s = sentinelReducer(s, wait(4));
    expect(official(s)).toEqual({ primary: "R2", epoch: 1 });
    expect(s.redis.filter((r) => r.up && r.role === "primary").map((r) => r.id)).toEqual(["R2"]);
  });
  it("need the quorum too when it is more than half", () => {
    expect(votesNeeded(initSentinel({ ...DEFAULTS, sentinels: 5, quorum: 4 }))).toBe(4);
    const s = play({ sentinels: 5, quorum: 5 }, { type: "kill", id: "S5" }, { type: "kill", id: "R1" }, wait(20));
    expect(official(s).primary).toBe("R1");
  });
  it("give one vote in each round", () => {
    const s = play({ sentinels: 5, quorum: 3 }, { type: "kill", id: "R1" }, wait(12));
    const votes = s.log.filter((l) => /votes for S\d in round/.test(l.text)).map((l) => `${l.text.slice(0, 2)}@${l.text.match(/round (\d+)/)![1]}`);
    expect(votes.length).toBeGreaterThan(2);
    expect(new Set(votes).size).toBe(votes.length);
  });
  it("can't save the changes of a primary that is cut off, but the setting limits them", () => {
    const cut = (p: Partial<Params>) => play({ sentinels: 5, quorum: 3, ...p }, wait(3), { type: "cut", box: 0 }, wait(40));
    expect(lostWrites(cut({})).length).toBeGreaterThan(35);
    const less = lostWrites(cut({ minReplicas: true, maxLag: 5 })).length;
    expect(less).toBeLessThan(15);
    expect(less).toBeGreaterThan(0);
  });
});

describe("lesson: why you need Sentinel", () => {
  it("follows the steps", () => {
    render(<SentinelLab />);
    press("1 second later", 3);
    press("Stop R1");
    let n = 0;
    for (; stat("Servers that act as primary") !== "R2" && n < 20; n++) press("1 second later");
    expect(n).toBeGreaterThanOrEqual(6);
    expect(n).toBeLessThanOrEqual(8);
    press("10 seconds later");
    expect(text().match(/writes to R2/g)).toHaveLength(2);
    press("Start R1");
    press("10 seconds later");
    expect(text()).toContain("+convert-to-slave. R1 becomes a replica of R2");
  });
});

describe("lesson: is it really down", () => {
  it("follows the steps", () => {
    render(<SentinelLab />);
    press("Stop R1");
    press("1 second later", 6);
    expect(text()).toContain("+odown. 2 of us");
    press("Reset");
    press("Cut off computer 3");
    press("10 seconds later");
    expect(text()).toContain("S3: +sdown. I think R1 is down.");
    expect(text()).not.toContain("+odown");
    expect(stat("Servers that act as primary")).toBe("R1");
    press("Reset");
    set("Quorum", "3");
    press("Stop S3");
    press("Stop R1");
    press("10 seconds later", 2);
    expect(text()).toContain("+sdown");
    expect(text()).not.toContain("+odown");
    expect(stat("Servers that act as primary")).toBe("none");
  });
});

describe("lesson: vote, and choose", () => {
  it("follows the steps", () => {
    render(<SentinelLab />);
    press("Stop R1");
    press("10 seconds later");
    expect(stat("Servers that act as primary")).toBe("R2");
    expect(text()).toMatch(/S\d votes for S\d in round 1/);
    press("Reset");
    set("Priority of R3", "10");
    press("Stop R1");
    press("10 seconds later");
    expect(stat("Servers that act as primary")).toBe("R3");
    press("Reset");
    press("5");
    set("Quorum", "2");
    expect(stat("Votes that a leader needs")).toBe("3 of 5");
    for (const x of ["S3", "S4", "S5", "R1"]) press(`Stop ${x}`);
    press("10 seconds later", 2);
    expect(text()).toContain("-failover-abort-not-elected");
    expect(stat("Servers that act as primary")).toBe("none");
    press("Reset");
    set("Priority of R2", "0");
    set("Priority of R3", "0");
    press("Stop R1");
    press("10 seconds later");
    expect(text()).toContain("-failover-abort-no-good-slave");
  });
});

describe("lesson: how programs find the primary", () => {
  const connect = () => {
    for (let i = 0; i < 8 && !screen.queryByRole("button", { name: "Connected" }); i++) press(/^(Ask a Sentinel|Connect to server|Check with ROLE)/);
  };
  it("asks, connects, checks, and does it again after a failover", () => {
    render(<SentinelLab variant="client" />);
    press("Ask a Sentinel");
    press("Connect to server A");
    press("Check with ROLE");
    press("Send a SET");
    expect(stat("Changes that worked")).toBe("1");
    press("Failover to server B");
    press("Send a SET");
    connect();
    press("Send a SET");
    expect(text()).toContain("SET on server B: OK.");
  });
  it("isn't fooled by a Sentinel that is late", () => {
    render(<SentinelLab variant="client" />);
    connect();
    press("Failover, and one Sentinel is late");
    press("Send a SET");
    press("Ask a Sentinel");
    press("Connect to server A");
    expect(text()).toContain("Server A doesn't answer. The program asks a Sentinel again.");
    press("Server A comes back");
    press("Ask a Sentinel");
    press("Connect to server A");
    press("Check with ROLE");
    expect(text()).toContain("Server A answers: slave.");
    press("The late Sentinel hears the news");
    connect();
    press("Send a SET");
    expect(text()).toContain("SET on server B: OK.");
  });
  it("stays broken with a fixed address", () => {
    render(<SentinelLab variant="client" />);
    press("The address of server A");
    press("Connect to server A");
    press("Failover to server B");
    press("Send a SET");
    press("Connect to server A", 3);
    expect(text()).toContain("The program knows no other address");
    press("Server A comes back");
    press("Connect to server A");
    press("Send a SET");
    expect(text()).toContain("READONLY");
  });
});

describe("lesson: two primaries", () => {
  it("follows the steps", () => {
    render(<SentinelLab variant="split" />);
    press("1 second later", 3);
    press("Cut off computer 1");
    press("10 seconds later", 3);
    expect(stat("Servers that act as primary")).toBe("R1 and R2");
    const open = Number(stat("OK, but lost"));
    expect(open).toBeGreaterThanOrEqual(26);
    expect(open).toBeLessThanOrEqual(34);
    press("Repair the network");
    press("10 seconds later", 2);
    expect(text()).toMatch(/R1 becomes a replica of R2 and throws away \d+ changes/);
    press("Reset");
    fireEvent.click(screen.getByLabelText("min-replicas-to-write 1"));
    set("Longest silence of a replica", "3");
    press("1 second later", 3);
    press("Cut off computer 1");
    press("10 seconds later");
    const a = Number(stat("OK, but lost"));
    press("10 seconds later", 2);
    expect(Number(stat("OK, but lost"))).toBe(a);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(8);
    expect(text()).toContain("NOREPLICAS");
  });
});
