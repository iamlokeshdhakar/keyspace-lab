/** Module 2: the life of a server, and the way of a command through it. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MiniRedis } from "@/engine/redis";
import { LifecycleLab } from "@/labs/foundations/lifecycle";
import { TerminalLab } from "@/labs/basics";
import { story } from "@/lib/story";
import { life, newLife, READY, type Life, type LifeAction } from "@/sims/lifecycle";

const text = () => document.body.textContent ?? "";
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const run = (s: Life, ...a: LifeAction[]) => a.reduce(life, s);
const start: LifeAction[] = Array.from({ length: READY }, () => ({ type: "next" }));
const visits = (n: number): LifeAction[] => Array.from({ length: n }, () => ({ type: "visit" }));

describe("the life of a server", () => {
  it("answers PING only when it is ready", () => {
    let s = newLife();
    const heard: string[] = [];
    for (let i = 0; i <= READY; i++) {
      heard.push(life(s, { type: "ping" }).log.at(-1)!.text);
      s = life(s, { type: "next" });
    }
    expect(heard[0]).toContain("Connection refused");
    expect(heard[1]).toContain("Connection refused");
    expect(heard[2]).toContain("no answer comes yet");
    expect(heard[3]).toContain("LOADING");
    expect(heard[4]).toBe("PING: PONG");
  });
  // Each of these was tried on redis-server 7.0.15.
  it("keeps the data after SHUTDOWN and SIGTERM, and loses it after a crash", () => {
    for (const how of ["shutdown", "sigterm"] as const) expect(run(newLife(), ...start, ...visits(5), { type: "stop", how }, ...start)).toMatchObject({ memory: 5, file: 5, lost: 0 });
    const five = run(newLife(), ...start, ...visits(5), { type: "stop", how: "shutdown" }, ...start, ...visits(3));
    for (const how of ["crash", "nosave"] as const) expect(run(five, { type: "stop", how }, ...start)).toMatchObject({ memory: 5, file: 5, lost: 3 });
  });
  it("doesn't save at SHUTDOWN without a rule for snapshots, but still loads the old file", () => {
    const s = run(newLife(), ...start, ...visits(5), { type: "stop", how: "shutdown" }, ...start, { type: "snapshots", on: false }, ...visits(2), { type: "stop", how: "shutdown" }, ...start);
    expect(s).toMatchObject({ memory: 5, file: 5, lost: 2 });
  });
  it("shows what the lesson says", () => {
    render(<LifecycleLab />);
    press("Next step of the start");
    press("Ask PING");
    expect(text()).toContain("Connection refused");
    for (let i = 0; i < 3; i++) press("Next step of the start");
    expect((screen.getByRole("button", { name: "Next step of the start" }) as HTMLButtonElement).disabled).toBe(true);
    press(/Add a visit/);
    press("Cut the power");
    expect(text()).toContain("1 visit lost.");
    press("Reset");
    expect(text()).toContain("The server is off.");
  });
});

describe("the way of a command through the server", () => {
  const r = new MiniRedis({ now: () => 0 });
  const tell = (line: string) => story(r.exec(line)).map((p) => p.text).join(" ");
  it("has its own words for the ten first commands", () => {
    expect(tell("PING")).toContain("14 bytes came in: the command PING with no details.");
    expect(tell("SET city Pune EX 60")).toContain("saved the moment when the key ends");
    expect(tell("GET city")).toMatch(/found the key.*10 bytes went back/);
    expect(tell("GET nobody")).toContain("There is no such key");
    expect(tell("TTL city")).toContain("subtracted");
    expect(tell("TYPE city")).toContain("what kind of value");
    expect(tell("EXISTS city city nobody")).toContain("counted what it found: 2");
    expect(tell("DBSIZE")).toContain("didn't have to count");
    expect(tell("INFO server")).toContain("about itself");
    expect(tell("EXPIRE nobody 5")).toContain("set no end time");
    expect(tell("DEL city nobody")).toContain("took 1 key out");
    expect(tell("TTL city")).toContain("-2");
  });
  it("says at which step a wrong command stops", () => {
    expect(story(r.exec("GTE city"))).toHaveLength(3);
    expect(tell("GTE city")).toContain("didn't find it");
    expect(tell("GET")).toContain("the number of details is wrong");
    r.exec("SET word hello");
    expect(tell("INCR word")).toContain("found a problem and stopped");
  });
  it("stands beside the terminal", () => {
    render(<TerminalLab variant="settings" />);
    expect(text()).toContain("Type CONFIG GET maxmemory");
    const box = screen.getByLabelText("Redis command");
    for (const [line, want] of [["CONFIG REWRITE", "without a config file"], ["PING", "What the server did with PING"]] as const) {
      fireEvent.change(box, { target: { value: line } });
      fireEvent.submit(box.closest("form")!);
      expect(text()).toContain(want);
    }
  });
});
