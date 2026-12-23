/** Module 4: the block of a text, and how a string changes. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sdsAppend, sdsNew } from "@/engine/sizes";
import { BlockLab } from "@/labs/foundations/block";
import { StringLab } from "@/labs/structures";
import { plan } from "@/sims/block";

const text = () => document.body.textContent ?? "";
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find(Boolean);

describe("the block of a text", () => {
  // DEBUG SDSLEN on redis-server 7.0.15: length, room and block.
  it("gives the sizes of a real server", () => {
    for (const [len, room, block] of [[60, 60, 64], [61, 76, 80], [76, 76, 80], [77, 92, 96], [92, 92, 96], [100, 108, 112], [108, 108, 112], [109, 124, 128], [124, 124, 128], [125, 156, 160], [156, 156, 160], [157, 188, 192], [200, 220, 224], [252, 252, 256], [1_000_000, 1_048_566, 1_048_576]])
      expect(sdsNew(len!), String(len)).toMatchObject({ alloc: room, bytes: block });
    expect(sdsAppend(sdsNew(60), 10).sds).toMatchObject({ len: 70, alloc: 156, bytes: 160 });
    expect(sdsAppend(sdsNew(1_000_000), 100_000).sds).toMatchObject({ len: 1_100_000, alloc: 2_621_430, bytes: 2_621_440 });
  });
  it("shows the sizes around the block", () => {
    expect(plan(100, "set")).toMatchObject({ asked: 104, block: 112, room: 108, near: [80, 96, 112, 128, 160] });
    expect(plan(100, "append")).toMatchObject({ want: 200, block: 224 });
  });
  it("works as the lesson says", () => {
    render(<BlockLab />);
    press("1 byte more");
    expect(stat("Bytes in the block")).toBe("80");
    press("100");
    for (let i = 0; i < 8; i++) press("1 byte more");
    expect(stat("Bytes in the block")).toBe("112");
    press("1 byte more");
    expect(stat("Length of the text")).toBe("109");
    expect(stat("Bytes in the block")).toBe("128");
    press("100");
    press("Grown by one byte (APPEND)");
    expect(text()).toContain("45% text");
    expect(stat("Bytes in the block")).toBe("224");
    const free = () => Number(stat("Free room")!.replace(/,/g, ""));
    press("1,000,000");
    expect(free()).toBeGreaterThan(1_000_000);
    press("2,000,000");
    expect(free()).toBeLessThan(1_200_000);
    fireEvent.change(screen.getByLabelText("Length of the text, in bytes"), { target: { value: "abc" } });
    expect(text()).toContain("Type a whole number from 42");
  });
});

describe("a string that changes", () => {
  it("grows as the lesson says", () => {
    render(<StringLab variant="sds" />);
    const fresh = () => document.querySelectorAll(".growth .tag").length;
    press("Add it at the end (APPEND)");
    expect(fresh()).toBe(1);
    press("Add it at the end (APPEND)");
    expect(fresh()).toBe(1);
    press("Add it at the end (APPEND)");
    expect(fresh()).toBe(2);
    expect(stat("Length of the value")).toBe("30 bytes");
    expect(stat("Free room for more text")).toBe("30 bytes");
    for (let i = 0; i < 4; i++) press("Add one letter, 10 times");
    expect(fresh()).toBe(3);
    expect(stat("Length of the value")).toBe("70 bytes");
    press("Reset");
    expect(fresh()).toBe(0);
    expect(document.querySelectorAll(".growth li")).toHaveLength(1);
  });
  it("counts as the lesson says", () => {
    render(<StringLab variant="counters" />);
    const enc = () => stat("Encoding (how it is stored)");
    press("Add 1 (INCR)");
    press("Subtract 1 (DECR)");
    expect(enc()).toBe("int");
    expect(stat("Blocks of memory")).toBe("1");
    press("Delete the key (DEL)");
    press("Subtract 1 (DECR)");
    expect(text()).toContain("(integer) -1");
    press("A decimal number");
    press("Add 0.1 (INCRBYFLOAT)");
    expect(text()).toContain("3.1");
    expect(enc()).toBe("embstr");
  });
});
