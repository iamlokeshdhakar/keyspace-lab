/** Module 27: Pub/Sub and streams with groups, step by step as in the lessons. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MessagingLab } from "@/labs/programming/messaging";
import { initStreams, lagOf, streamsReducer, type StreamAction } from "@/sims/streams";
import { initPubsub, pubsubReducer } from "@/sims/pubsub";

const click = (name: string | RegExp, n = 1) => {
  for (let i = 0; i < n; i++) fireEvent.click(screen.getAllByRole("button", { name })[0]);
};
const pick = (label: string, v: string) => fireEvent.change(screen.getByRole("combobox", { name: label }), { target: { value: v } });
const slide = (label: string, v: number) => fireEvent.change(screen.getByRole("slider", { name: new RegExp(`^${label}`) }), { target: { value: String(v) } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find(Boolean);
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

describe("lesson: Pub/Sub and its limits", () => {
  it("loses messages for those who are away", () => {
    render(<MessagingLab />);
    click("PUBLISH");
    expect(stat("Last PUBLISH reply")).toBe("4");
    click("Disconnect mail");
    click("PUBLISH");
    expect(stat("Last PUBLISH reply")).toBe("3");
    click("Reconnect mail");
    click("Disconnect the stream reader");
    click("PUBLISH");
    click("Reconnect the stream reader");
    expect(text()).toContain("asked for everything after entry 2, and got 1");
    pick("Channel", "news");
    click("PUBLISH");
    expect(stat("Last PUBLISH reply")).toBe("0");
  });
  it("closes a slow listener", () => {
    render(<MessagingLab />);
    pick("Message size, KB", "1024");
    click("Stall mail");
    click("PUBLISH 10 times");
    click("Wait 30 s", 2);
    expect(text()).not.toContain("was disconnected");
    click("Wait 30 s");
    expect(text()).toContain("stayed over 8 MB for more than 60 seconds");
    click("Reconnect mail");
    click("Stall mail");
    click("PUBLISH 10 times", 3);
    expect(text()).not.toContain("reached 32 MB");
    click("PUBLISH 10 times");
    expect(text()).toContain("reached 32 MB");
  });
  it("counts copies, not clients, as the server does", () => {
    const s = pubsubReducer(initPubsub(), { type: "publish", channel: "ordinary", kb: 1 });
    expect(s.receivers).toBe(2);
  });
});

describe("lesson: streams and consumer groups", () => {
  it("shares in one group and repeats in the other", () => {
    render(<MessagingLab variant="groups" />);
    click("ana: Read one");
    click("ben: Read one");
    expect(text()).toContain("XREADGROUP billing ben: got 2-0");
    click("indexer: Read one");
    expect(text()).toContain("XREADGROUP search indexer: got 1-0");
    expect(stat("billing: pending")).toBe("2");
    click("ana: Work and XACK");
    expect(stat("billing: pending")).toBe("1");
    expect(text()).toContain("1-0 order 1: done");
    click("ben: Crash");
    click("ana: Read one");
    expect(text()).toContain("XREADGROUP billing ana: got 3-0");
    expect(text()).toContain("2-0 order 2: pending, ben");
  });
});

describe("lesson: how long do entries stay?", () => {
  it("cuts off too much", () => {
    render(<MessagingLab variant="keep" />);
    click("ana: Read one");
    click("XTRIM MAXLEN 2");
    expect(text()).toContain("Removed 1-0, 2-0. Nobody in billing and search has read all of them. Some were still pending in billing.");
    click("ana: Work and XACK");
    expect(text()).toContain("was nil");
    click("Reset");
    click("ana: Read one");
    click("ana: XACKDEL ACKED");
    expect(text()).toContain("another group still needs it");
    click("indexer: Read one");
    click("indexer: XACKDEL ACKED");
    expect(text()).toContain("removed from the stream");
    expect(text()).not.toContain("1-0 order 1: done");
  });
});

describe("lesson: pending entries and recovery", () => {
  const crash = () => {
    click("ana: Read one");
    click("ana: Work, crash before XACK");
    click("ben: XAUTOCLAIM after 60 s");
    expect(text()).toContain("nothing has been pending for 60 s");
    click("Wait a minute");
    click("ben: XAUTOCLAIM after 60 s");
    click("ben: Work and XACK");
  };
  it("pays twice, or once with a list", () => {
    render(<MessagingLab variant="recovery" />);
    crash();
    expect(stat("Paid more than once")).toBe("1");
    click("Reset");
    fireEvent.click(screen.getByRole("checkbox", { name: /write down/ }));
    crash();
    expect(stat("Paid more than once")).toBe("0");
    expect(text()).toContain("was already done");
  });
  it("puts a broken order aside, and knows a repeated one", () => {
    render(<MessagingLab variant="recovery" />);
    for (let i = 0; i < 3; i++) {
      click("ben: Read one");
      click("ben: Work and XACK");
    }
    click("XADD a broken order");
    click("ben: Read one");
    click("ben: Work and XACK");
    for (let i = 0; i < 3; i++) {
      expect(text()).not.toContain("copied order 4");
      click("ben: XNACK FAIL");
      click("ben: XAUTOCLAIM after 60 s");
    }
    click("ben: Give up after 3 tries");
    expect(stat("Broken orders put aside")).toBe("1");
    expect(stat("billing: pending")).toBe("0");
    click("Send the last order again");
    expect(text()).toContain("in the stream a second time");
    click("XADD with IDMP");
    click("XADD an order");
    click("Send the last order again");
    expect(text()).toContain("nothing was added");
  });
});

describe("lesson: sharded Pub/Sub", () => {
  it("counts the copies", () => {
    render(<MessagingLab variant="sharded" />);
    expect(stat("Copies for each message")).toBe("5");
    slide("Primaries", 12);
    expect(stat("Copies for each message")).toBe("23");
    click("SPUBLISH");
    pick("Sent to", stat("Where a listener connects")!);
    expect(stat("Copies for each message")).toBe("1");
    const owner = stat("Where a listener connects");
    fireEvent.change(screen.getByRole("textbox", { name: "Channel" }), { target: { value: "chat:{room9}" } });
    expect(stat("Where a listener connects")).not.toBe(owner);
    expect(text()).toContain("MOVED");
  });
});

describe("the stream model", () => {
  const run = (...a: StreamAction[]) => a.reduce(streamsReducer, initStreams([["g", ["a"]]], 5));
  const read: StreamAction = { type: "read", group: "g", consumer: "a", count: 2 };
  it("counts the lag after a trim as the source does", () => {
    const s = run(read, { type: "trim", keep: 2 });
    expect(lagOf(s, s.groups[0])).toBe(2);
    const t = run(read, { type: "trim", keep: 4 });
    expect(lagOf(t, t.groups[0])).toBe(3);
  });
});
