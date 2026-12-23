/** Module 11: each lab does what its lesson says, step by step. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EvictionLab } from "@/labs/memory-pressure";

const press = (name: string | RegExp, times = 1) => {
  for (let i = 0; i < times; i++) fireEvent.click(screen.getAllByRole("button", { name })[0]);
};
const choose = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const slide = (name: RegExp, v: number) => fireEvent.change(screen.getByRole("slider", { name }), { target: { value: String(v) } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent)[0];
const keys = () => [...document.querySelectorAll(".grid-keys button b")].map((x) => x.textContent).join("");
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const RULE = "Rule (maxmemory-policy)";

describe("the rules", () => {
  it("lru deletes the oldest, noeviction refuses, random takes any", () => {
    render(<EvictionLab />);
    press("Add a key", 5);
    expect(keys()).toBe("bcdefghijklm");
    choose(RULE, "noeviction");
    expect(keys()).toBe("abcdefghijkl");
    expect(stat("New keys refused")).toBe("1");
    choose(RULE, "allkeys-random");
    expect(keys()).toHaveLength(12);
    expect(keys()).toContain("a");
  });
  it("volatile rules delete a, d and g, and then refuse", () => {
    render(<EvictionLab />);
    choose(RULE, "volatile-lru");
    press("Add a key", 7);
    expect(keys()).toBe("bcefhijklmno");
    press("Add a key", 2);
    expect(stat("New keys refused")).toBe("2");
    press("Reset");
    choose(RULE, "volatile-ttl");
    press("Add a key", 5);
    expect(keys()).toBe("bcdefghijklm");
  });
  it("protected keys let the memory grow to 15", () => {
    render(<EvictionLab />);
    press("Add a key", 4);
    press("Protect every key (BLESS)");
    for (let i = 0; i < 3; i++) {
      press("Add a key");
      press("Protect every key (BLESS)");
    }
    expect(stat("Keys in memory (the limit is 12)")).toBe("15");
    press("Add a key");
    expect(stat("New keys refused")).toBe("1");
  });
});

describe("LRU, LFU or random", () => {
  const last = () => [...document.querySelectorAll(".bars")].map((b) => [...b.querySelectorAll(".v")].map((x) => x.textContent).join(" "));
  it("shows the three stories of the lesson", () => {
    render(<EvictionLab variant="compare" />);
    expect(last()).toEqual(["81% 87% 74%", "82% 87% 71%", "86% 89% 71%"]);
    press("A program reads everything once");
    expect(last()[2]).toBe("71% 84% 60%");
    press("Other items become popular");
    expect(last().slice(1)).toEqual(["72% 38% 60%", "82% 40% 74%"]);
    expect(text()).toContain("At the end, allkeys-lru has the best hit rate, with 82%.");
  });
  it("more page views delete more keys, and the hit rate doesn't fall", () => {
    render(<EvictionLab variant="sampling" />);
    expect(text()).toMatch(/Checks 5 keysaverage choice: number 23 of 200 \(1 is the best\), hit rate 73%/);
    slide(/^Page views/, 3000);
    expect(text()).toMatch(/Checks 5 keysaverage choice: number \d+ of 200 \(1 is the best\), hit rate 75%/);
    expect(text()).toContain("has a hit rate of 76%");
  });
});
