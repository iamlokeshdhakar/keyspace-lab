/** Module 26: scripts and functions, step by step as in the lessons. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ScriptLab } from "@/labs/programming/script";

const press = (name: string | RegExp, n = 1) => {
  for (let i = 0; i < n; i++) fireEvent.click(screen.getAllByRole("button", { name })[0]);
};
const pick = (label: string, v: string) => fireEvent.change(screen.getByRole("combobox", { name: label }), { target: { value: v } });
const type = (label: string, v: string) => fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value: v } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find(Boolean);
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const answer = () => screen.getByLabelText("Answer").textContent ?? "";

describe("lesson: your first script", () => {
  it("follows the steps", () => {
    render(<ScriptLab />);
    press("EVAL");
    expect(answer()).toBe("(integer) 2");
    press("EVAL", 2);
    expect(answer()).toBe("(integer) 0");
    press("EVAL");
    expect(answer()).toContain("SOLDOUT only 0 left");
    pick("Example", "Fails halfway");
    press("EVAL");
    expect(answer()).toContain("ERR value is not an integer");
    expect(text()).toContain("half = written");
    pick("Example", "Catch the mistake");
    press("EVAL");
    expect(answer()).toContain("caught: ERR value is not an integer");
    pick("Example", "Answers that change");
    press("EVAL");
    expect(answer().split("\n").map((l) => l.trim())).toEqual(["1) (integer) 3", '2) "text"', "3) (integer) 1", "4) (nil)", "5) FINE"]);
    pick("Example", "Dice and time");
    press("EVAL");
    expect(text()).toMatch(/PEXPIREAT prize \d+/);
  });
});

describe("lesson: send it only once", () => {
  it("follows the steps", () => {
    render(<ScriptLab variant="cache" />);
    press("EVALSHA");
    expect(answer()).toContain("NOSCRIPT");
    press("EVAL");
    press("EVALSHA");
    expect(answer()).toBe("(integer) 1");
    press("Restart the server");
    press("EVALSHA");
    expect(answer()).toContain("NOSCRIPT");
    expect(text()).toContain("stock:7 = 1");
    press("SCRIPT LOAD");
    expect(text()).toContain("stock:7 = 1");
    expect(stat("Does the server know it?")).toBe("yes");
    press("EVALSHA");
    expect(answer()).toBe("(integer) 0");
    const before = stat("Short name (SHA1)");
    type("Script", (screen.getByRole("textbox", { name: "Script" }) as HTMLTextAreaElement).value.replace("SOLDOUT", "SOLDOUR"));
    expect(stat("Short name (SHA1)")).not.toBe(before);
    expect(stat("Does the server know it?")).toBe("no");
  });
});

describe("lesson: functions", () => {
  it("follows the steps", () => {
    render(<ScriptLab variant="functions" />);
    press("FCALL");
    expect(answer()).toContain("Function not found");
    press("FUNCTION LOAD");
    press("FCALL");
    expect(answer()).toBe("(integer) 2");
    press("FUNCTION LOAD");
    expect(answer()).toContain("already exists");
    fireEvent.click(screen.getByRole("checkbox", { name: "with REPLACE" }));
    press("FUNCTION LOAD");
    expect(answer()).toContain("stock");
    press("Restart the server");
    press("FCALL");
    expect(answer()).toBe("(integer) 1");
    press("FCALL_RO");
    expect(answer()).toMatch(/Can not execute a script with write flag/i);
    type("Function", "peek");
    press("FCALL_RO");
    expect(answer()).toBe("(integer) 1");
    pick("Example", "Says no-writes, but writes");
    press("FUNCTION LOAD");
    expect(answer()).not.toContain("(error)");
    press("FCALL");
    expect(answer()).toContain("Write commands are not allowed from read-only scripts");
  });
});

describe("lesson: a script that never ends", () => {
  it("follows the steps", () => {
    render(<ScriptLab variant="slow" />);
    press("EVAL");
    press("PING");
    expect(text()).toContain("BUSY Redis is busy running a script");
    press("SCRIPT KILL");
    press("PING");
    expect(text()).toContain("PONG");
    pick("Example", "Writes, and then never ends");
    press("EVAL");
    press("SCRIPT KILL");
    expect(text()).toContain("UNKILLABLE");
    press("SHUTDOWN NOSAVE");
    expect(stat("Main thread")).toBe("free");
  });
});

describe("lesson: scripts in a cluster", () => {
  it("follows the steps", () => {
    render(<ScriptLab variant="cluster" />);
    press("EVAL");
    expect(answer()).toContain("MOVED 12568");
    pick("Send it to server", "C");
    press("EVAL");
    expect(answer()).toBe("(integer) 5");
    pick("Example", "Two keys without a tag");
    press("EVAL");
    expect(answer()).toContain("CROSSSLOT");
    pick("Example", "A key that you didn't name");
    press("EVAL");
    expect(answer()).toBe("(integer) 5");
    type("ARGV", "7");
    press("EVAL");
    expect(answer()).toContain("non local key");
    expect(text()).toContain("{u7}:cart = 3");
    type("ARGV", "2");
    press("#!lua");
    press("EVAL");
    expect(answer()).toContain("do not hash to the same slot");
  });
});
