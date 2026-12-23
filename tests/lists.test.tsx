/** Module 5: a list from outside, its inside, and the way to one position. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ListWalkLab } from "@/labs/foundations/listwalk";
import { ListLab } from "@/labs/structures";
import { linkedMemory, memory, walk } from "@/sims/listwalk";

const text = () => document.body.textContent ?? "";
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find(Boolean);
const row = () => [...document.querySelectorAll(".positions b")].map((x) => x.textContent);

describe("the way to a position", () => {
  // DEBUG OBJECT and MEMORY USAGE on redis-server 7.0.15, a million values name:0000000 to name:0999999.
  it("has the nodes and the memory of a real server", () => {
    expect(walk(1_000_000, 0, "-2").nodes).toBe(1713);
    expect(walk(100_000, 0, "-1").nodes).toBe(344);
    expect(walk(100_000, 0, "-5").nodes).toBe(22);
    expect(Math.abs(memory(1_000_000, "-2").quick / 14_096_383 - 1)).toBeLessThan(0.0001);
    expect(linkedMemory([1, 1, 1])).toBe(96);
  });
  it("starts at the nearer end", () => {
    expect(walk(1_000_000, 0, "-2")).toMatchObject({ from: "front", passed: 0, steps: 0 });
    expect(walk(1_000_000, 999_999, "-2")).toMatchObject({ from: "back", passed: 0, steps: 0 });
    expect(walk(1_000_000, 999_000, "-2")).toMatchObject({ from: "back", passed: 2 });
    expect(walk(1_000_000, 499_999, "-2")).toMatchObject({ from: "front", passed: 856, steps: 95 });
  });
  it("works as the lesson says", () => {
    render(<ListWalkLab />);
    press("The last value");
    expect(stat("Steps in total")).toBe("0");
    press("The middle");
    expect(text()).toContain("goes past 856 nodes, and steps over 95 values");
    expect(stat("Memory of this list")).toBe("13.44 MB");
    expect(stat("Memory with one block for each value")).toBe("38.15 MB");
    press("Nodes of 64 KB");
    expect(text()).toContain("goes past 106 nodes, and steps over 760 values");
    press("1,000 values");
    expect(text()).toContain("starts at the front, goes past 0 nodes");
    type("Position to read (LINDEX)", "5000");
    expect(text()).toContain("Type a whole number from 0 to 999");
  });
});

describe("a list from outside", () => {
  it("works as the lesson says", () => {
    render(<ListLab variant="ends" />);
    press("Add at the back (RPUSH)");
    press("Add at the front (LPUSH)");
    expect(row()).toEqual(["dia", "ana", "ben", "cem"]);
    press("Take from the front (LPOP)");
    expect(text()).toContain('"dia"');
    press("Take from the back (RPOP)");
    expect(text()).toContain('"cem"');
    for (let i = 0; i < 3; i++) press("Add at the back (RPUSH)");
    type("First position", "-2");
    type("Last position", "-1");
    press("Read this part (LRANGE)");
    expect(document.querySelectorAll(".positions .lit")).toHaveLength(2);
    type("First position", "0");
    type("Last position", "2");
    press("Keep only this part (LTRIM)");
    expect(row()).toHaveLength(3);
    for (let i = 0; i < 3; i++) press("Take from the front (LPOP)");
    expect(text()).toContain("the key doesn't exist any more");
    press("Add at the back (RPUSH)");
    expect(row()).toHaveLength(1);
  });
});

describe("a list from inside", () => {
  it("counts the bytes that move", () => {
    render(<ListLab variant="listpack" />);
    press("Add at the back (RPUSH)");
    type("Value", "hello");
    press("Add at the back (RPUSH)");
    type("Value", "007");
    press("Add at the back (RPUSH)");
    expect(stat("Bytes moved by the last command")).toBe("1 byte");
    press("Add at the front (LPUSH)");
    expect(stat("Bytes moved by the last command")).toBe("18 bytes");
    for (let i = 0; i < 3; i++) press("Add 3,000 letters");
    expect(stat("Encoding (how it is stored)")).toBe("quicklist");
  });
});
