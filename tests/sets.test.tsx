/** Module 7: the sorted row, combined sets, the way back to a small form, and a TTL for one member. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MiniRedis } from "@/engine/redis";
import { RowSearchLab } from "@/labs/foundations/rowsearch";
import { SetLab } from "@/labs/structures";
import { bytes, row, search } from "@/sims/intset";

const text = () => document.body.textContent ?? "";
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find(Boolean);
const inAnswer = () => [...document.querySelectorAll(".mix tr.on td:first-child")].map((x) => x.textContent);

describe("the search in a sorted row", () => {
  it("finds every number and nothing else, with few looks", () => {
    for (const [n, most] of [[15, 4], [100, 7], [512, 10]]) {
      const r = row(n, "small");
      expect(r.every((x) => search(r, x).found)).toBe(true);
      expect(r.some((x) => search(r, x + 1).found)).toBe(false);
      expect(Math.max(...r.map((x) => search(r, x).looks.length))).toBe(most);
    }
    expect(search(row(15, "small"), 9)).toMatchObject({ outside: "before", looks: [] });
    expect(search(row(15, "small"), 151)).toMatchObject({ outside: "after", looks: [] });
  });
  it("has the size of the set in the simulator", () => {
    for (const b of ["small", "medium", "large"] as const) {
      const r = new MiniRedis({ now: () => 0 });
      const list = row(100, b);
      r.call(["SADD", "s", ...list.map(String)]);
      const kv = r.db.get("s");
      expect(kv?.value.enc).toBe("intset");
      expect(kv && r.memoryParts(kv).find((p) => p.label === "Intset")?.requested).toBe(bytes(list));
    }
  });
  it("works as the lesson says", () => {
    render(<RowSearchLab />);
    const looks = () => stat("Numbers that Redis looked at");
    expect(document.querySelector(".looks strong")?.textContent).toBe("80");
    press("One that is missing");
    expect(looks()).toBe("4");
    press("512 numbers");
    expect(looks()).toBe("9");
    type("Number to find (SISMEMBER)", "9000");
    expect(looks()).toBe("0");
    expect(text()).toContain("9,000 is bigger than the last number");
    expect(text()).toContain("1,032 bytes");
    press("One is 70,000");
    expect(stat("Bytes for each number")).toBe("4");
    expect(text()).toContain("2,056 bytes");
    type("Number to find (SISMEMBER)", "x");
    expect(text()).toContain("Type a whole number");
  });
});

describe("combined sets", () => {
  it("works as the lesson says", () => {
    render(<SetLab variant="combine" />);
    expect(inAnswer()).toEqual(["ben", "cleo"]);
    press("In any set (SUNION)");
    expect(inAnswer()).toEqual(["ana", "ben", "cleo", "dev"]);
    press("Only in the first (SDIFF)");
    expect(inAnswer()).toEqual(["ana"]);
    press("cake first");
    expect(inAnswer()).toEqual(["dev"]);
    press("Ben is ill");
    press("In all sets (SINTER)");
    expect(inAnswer()).toEqual(["ben"]);
    expect(stat("Encoding of tea")).toBe("listpack");
    press("Use numbers and not names");
    expect(stat("Encoding of tea")).toBe("intset");
    expect(stat("Encoding of the answer, if you save it")).toBe("intset");
    for (const n of ["tea", "cake"]) type(n, "");
    expect(stat("Encoding of tea")).toBe("no key");
    expect(text()).toContain("(empty");
  });
});

describe("the way back", () => {
  it("works as the lesson says", () => {
    render(<SetLab variant="encodings" />);
    const enc = () => stat("Encoding (how it is stored)");
    press("Add 1 and 9");
    press("Add the word apple");
    expect(enc()).toBe("listpack");
    press("Remove (SREM)");
    expect(enc()).toBe("listpack");
    press("Build it again (SUNIONSTORE ids ids)");
    expect(enc()).toBe("intset");
    press("Add 130 words");
    expect(enc()).toBe("hashtable");
  });
  it("needs the memory that the lesson names", () => {
    const r = new MiniRedis({ now: () => 0 });
    const size = () => { const kv = r.db.get("k"); return kv ? r.keyMemory(kv) : 0; };
    r.call(["SADD", "k", ...Array.from({ length: 300 }, (_, i) => String(10_000 + i * 7))]);
    expect(size()).toBe(664);
    r.call(["SADD", "k", "x"]);
    // Chains depend on the hash function, so the lesson says "about 7,700".
    expect(Math.abs(size() - 7700)).toBeLessThan(50);
  });
});

describe("a TTL for one member", () => {
  it("works as the lesson says", () => {
    render(<SetLab variant="member-ttl" />);
    const enc = () => stat("Encoding (how it is stored)");
    expect(enc()).toBe("intset");
    press("Give it a time (SEXPIRE)");
    expect(enc()).toBe("listpackex");
    press("5 seconds pass");
    expect(text()).toContain("Nobody asked for a member, so nothing was deleted.");
    press("Add it again (SADD)");
    expect(text()).toContain("5 s left");
    press("Add it with a time (SADDEX)");
    expect(text()).toContain("10 s left");
    press("20 seconds pass");
    expect([stat("Members in memory (SCARD)"), stat("Members that a reader gets (SMEMBERS)")]).toEqual(["3", "2"]);
    press("Is it there? (SISMEMBER)");
    expect(stat("Members in memory (SCARD)")).toBe("2");
  });
});
