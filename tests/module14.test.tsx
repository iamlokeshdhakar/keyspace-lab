/** Module 14: each lab does what its lesson says, step by step. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AofLab } from "@/labs/persistence";
import { AofLogLab, AofRepairLab } from "@/labs/storage/aof-log";
import { resp, SENT } from "@/sims/aoflog";

const press = (name: string | RegExp, times = 1) => {
  for (let i = 0; i < times; i++) fireEvent.click(screen.getAllByRole("button", { name })[0]);
};
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent)[0];
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const log = () => document.querySelector(".log-file")?.textContent?.trim();

describe("what goes into the log", () => {
  it("counts the bytes of RESP", () => {
    expect(resp("SET city Pune")).toBe("*3\r\n$3\r\nSET\r\n$4\r\ncity\r\n$4\r\nPune\r\n");
    expect(resp("SET city Pune")).toHaveLength(33);
    expect(resp("INCR views")).toHaveLength(25);
    expect(SENT.filter((c) => c.log === null)).toHaveLength(2);
  });
  it("shows the four steps of the lesson", () => {
    render(<AofLogLab />);
    press("SET city Pune");
    press("GET city");
    expect(log()).toBe("SET city Pune");
    press("SET code 77 EX 60");
    press("SPOP colours");
    expect(log()).toBe("SET city Pune\nSET code 77 PXAT 1798000060000\nSREM colours red");
    press("As in the file");
    expect(log()?.split("\n")[0].trim()).toBe("*3 $3 SET $4 city $4 Pune");
  });
});

describe("a damaged log", () => {
  // The same four cases were tried on a Redis 7.0.15 server: 7, no start, no start, 4.
  it("starts, refuses, and loses good commands in a repair", () => {
    render(<AofRepairLab />);
    const views = () => stat("Value of views after the start");
    press("Power cut while writing");
    press("Start Redis");
    expect(views()).toBe("7");
    press("Set aof-load-truncated to no");
    press("Power cut while writing");
    press("Start Redis");
    expect(text()).toContain("Unexpected end of file");
    press("Reset");
    press("Broken disk");
    press("Start Redis");
    expect(text()).toContain("Bad file format");
    press("Repair (redis-check-aof --fix)");
    press("Start Redis");
    expect(views()).toBe("4");
  });
});

describe("the three values of appendfsync", () => {
  it("loses nothing, three and three confirmed changes", () => {
    render(<AofLab />);
    press("always: before every answer");
    press("Add 1 (INCR hits)", 3);
    press("Let 0.1 s pass");
    press("Cut the power");
    expect(text()).toContain("No confirmed change was lost.");
    press("Reset");
    press("everysec: once a second");
    press("Add 1 (INCR hits)", 3);
    press("Let 0.1 s pass");
    press("Cut the power");
    expect(text()).toContain("3 confirmed changes lost");
    press("Reset");
    press("no: Redis never asks, Linux decides");
    press("Add 1 (INCR hits)", 3);
    press("Let 1 s pass", 5);
    press("Cut the power");
    expect(text()).toContain("3 confirmed changes lost");
  });
});
