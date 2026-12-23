/** Module 3: how a command comes in, is checked, and how the answer goes out. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BuffersLab } from "@/labs/foundations/buffers";
import { GateLab } from "@/labs/foundations/gate";
import { TurnLab } from "@/labs/foundations/turn";
import { arrive, newInbox, newOutbox, out, type OutAction, type Outbox } from "@/sims/buffers";
import { CALM, gate } from "@/sims/gate";
import { newTurn, turn, type Turn, type TurnAction } from "@/sims/turn";

const text = () => document.body.textContent ?? "";
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("a command arrives", () => {
  // CLIENT LIST on redis-server 7.0.15 shows qbuf=2 and argv-mem=3 for the same 15 bytes.
  it("keeps the bytes that are not finished", () => {
    const s = arrive(newInbox("one"), 15);
    expect(s).toMatchObject({ buffer: "$6", argv: ["SET"], parts: 3, done: [] });
  });
  it("ends with the same commands however the bytes are cut", () => {
    for (const size of [1, 2, 3, 7, 10, 25, 1000]) {
      let s = newInbox("three");
      while (s.coming) s = arrive(s, size);
      expect(s.done).toEqual(["SET user:1 John", "INCR hits", "GET user:1"]);
      expect(s).toMatchObject({ buffer: "", argv: [], parts: null });
    }
  });
  it("closes the connection after a broken message", () => {
    const s = arrive(newInbox("broken"), 1000);
    expect(s.closed).toBe(true);
    expect(s.log.at(-1)!.text).toContain("ERR Protocol error: invalid bulk length");
  });
  it("works as the lesson says", () => {
    render(<BuffersLab variant="in" />);
    for (let i = 0; i < 3; i++) press("The next bytes arrive");
    expect(text()).toContain("2 of 3");
    press("The next bytes arrive");
    expect(text()).toContain("The command is complete: SET user:1 John");
    press("Three commands together");
    press("All at once");
    press("The next bytes arrive");
    expect(text()).toContain("The command is complete: GET user:1");
    press("A broken message");
    press("The next bytes arrive");
    expect(text()).toContain("Redis closes the connection");
  });
});

describe("a slow client", () => {
  const run = (s: Outbox, ...a: OutAction[]) => a.reduce(out, s);
  it("lets the answers wait in Redis", () => {
    const three = run(newOutbox(), { type: "ask" }, { type: "ask" }, { type: "ask" });
    expect(three).toMatchObject({ buffer: 500, road: 100 });
    expect(run(three, { type: "read" })).toMatchObject({ buffer: 400, road: 100, read: 100 });
  });
  it("closes the connection at the limit", () => {
    expect(run(newOutbox(), { type: "limit", on: true }, { type: "ask" }, { type: "ask" }, { type: "ask" })).toMatchObject({ closed: true, buffer: 0 });
  });
  it("works as the lesson says", () => {
    render(<BuffersLab variant="out" />);
    for (let i = 0; i < 3; i++) press("Ask for 200 KB (GET report)");
    expect(text()).toContain("500 KB have to wait there");
    press("The client reads");
    expect(text()).toContain("Redis sends 100 KB more");
    press("Another client sends PING");
    expect(text()).toContain("gets PONG at once");
    press("Reset");
    press("Limit of 500 KB");
    for (let i = 0; i < 3; i++) press("Ask for 200 KB (GET report)");
    expect(text()).toContain("Redis closes the connection");
  });
});

describe("the checks", () => {
  // The order was tried on redis-server 7.0.15 and read in the source of 8.12.2.
  it("refuses in the order of Redis", () => {
    const all = { noLogin: true, readUser: true, full: true, replica: true, loading: true };
    const err = (c: string, s = {}) => gate(c, { ...CALM, ...s }).error?.split(" ").slice(0, 2).join(" ") ?? null;
    expect(err("SETT name Ana", all)).toBe("ERR unknown");
    expect(err("SET name", all)).toBe("ERR wrong");
    expect(err("PING", all)).toBe("NOAUTH Authentication");
    expect(err("AUTH secret", all)).toBeNull();
    expect(err("SET name Ana", { readUser: true, full: true })).toBe("NOPERM User");
    expect(err("SET name Ana", { full: true })).toBe("OOM command");
    expect(err("GET name", { full: true })).toBeNull();
    expect(err("DEL name", { full: true })).toBeNull();
    // A replica ignores the memory limit, so it answers READONLY.
    expect(err("SET name Ana", { full: true, replica: true })).toBe("READONLY You");
    expect(err("GET name", { replica: true, loading: true })).toBe("LOADING Redis");
  });
  it("works as the lesson says", () => {
    render(<GateLab />);
    expect(text()).toContain("It has passed all checks");
    fireEvent.click(screen.getByLabelText("The memory is full"));
    expect(text()).toContain("OOM command not allowed");
    press("DEL name");
    expect(text()).toContain("Redis runs DEL name");
  });
});

describe("one turn", () => {
  const run = (s: Turn, ...a: TurnAction[]) => a.reduce(turn, s);
  const next: TurnAction = { type: "next" };
  it("lets a late message wait for the next turn", () => {
    let s = run(newTurn(), { type: "send", client: "A" }, next, { type: "send", client: "B" }, next, next, next);
    expect(s.clients).toEqual({ A: "got its answer", B: "sent", C: "quiet" });
    s = run(s, next, next, next, next);
    expect(s.clients.B).toBe("got its answer");
    expect(s.turns).toBe(2);
  });
  it("runs a job after the clients, and sleeps without work", () => {
    expect(run(newTurn(), next)).toMatchObject({ phase: 0, turns: 0 });
    expect(run(newTurn(), { type: "time" }, { type: "send", client: "C" }, next, next)).toMatchObject({ jobs: 0, phase: 2 });
    expect(run(newTurn(), { type: "time" }, next, next, next)).toMatchObject({ jobs: 1, due: false });
  });
  it("works as the lesson says", () => {
    render(<TurnLab />);
    press("Client A sends a command");
    for (const b of ["Look for work", "Serve the clients", "Look at the regular jobs", "Send the answers"]) press(b);
    expect(text()).toContain("Client A: got its answer");
  });
});
