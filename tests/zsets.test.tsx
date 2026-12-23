/** Module 8: the small and large form, a part of the list, the B+ tree, and the comparison. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ZsetTreeLab } from "@/labs/compact/zset-tree";
import { ReadRangeLab } from "@/labs/foundations/readrange";
import { SkipListLab } from "@/labs/structures";

const text = () => document.body.textContent ?? "";
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find(Boolean);
const inAnswer = () => [...document.querySelectorAll(".mix tr.on td")].map((x) => x.textContent).filter((x) => /^[a-z]+$/.test(x ?? "") && x !== "yes");

describe("Module 8 labs, step by step as in the lessons", () => {
  it("small and large", () => {
    render(<SkipListLab variant="forms" />);
    press("Add (ZADD)");
    expect(stat("Encoding (how it is stored)")).toBe("listpack");
    const small = stat("Memory for the whole key");
    press("Add (ZADD)");
    expect(stat("Encoding (how it is stored)")).toBe("btree");
    const large = stat("Memory for the whole key");
    for (let i = 0; i < 3; i++) press("Take out the highest (ZPOPMAX)");
    expect(stat("Members")).toBe("2");
    expect(stat("Encoding (how it is stored)")).toBe("btree");
    press("Redis 8.10 and older");
    press("Add (ZADD)"); press("Add (ZADD)");
    expect(stat("Encoding (how it is stored)")).toBe("skiplist");
    expect([small, large, stat("Memory for the whole key")]).toEqual(["64 B", "584 B", "1.05 KB"]);
  });
  it("pages of a list", () => {
    render(<ReadRangeLab />);
    press("Page 1");
    expect(inAnswer()).toEqual(["ana", "bo", "chen"]);
    press("Page 2 by place");
    expect(inAnswer()).toEqual(["dev", "eli", "fay"]);
    press("Page 1");
    press("zed arrives with 5000 points");
    press("Page 2 by place");
    expect(inAnswer()).toEqual(["chen", "dev", "eli"]);
    press("Page 2 by score");
    expect(inAnswer()).toEqual(["dev", "eli", "fay"]);
    press("4100 to 4700 points");
    expect(inAnswer().length).toBeGreaterThan(0);
    press("Highest score first (REV)");
    expect(inAnswer()).toEqual([]);
  });
  it("the B+ tree", () => {
    render(<ZsetTreeLab variant="tree" />);
    press("Find the position (ZRANK)");
    expect(text()).toContain("1 + 4 = 5");
    press("Add (ZADD)");
    expect(stat("Leaves")).toBe("4");
    press("Read 5 from this place");
    expect(text()).toMatch(/kai.*eli.*fay.*gus.*hana/);
    press("Remove (ZREM)");
    expect(stat("Leaves")).toBe("3");
    press("Reset");
    press("Add 10 at the end"); press("Add 10 at the end");
    expect(stat("How full the leaves are")).toBe("94%");
    press("Reset");
    press("Add 10 at mixed places"); press("Add 10 at mixed places");
    expect(stat("How full the leaves are")).toBe("68%");
  });
  it("the comparison", () => {
    render(<ZsetTreeLab variant="compare" />);
    const get = () => ["Skip list: bytes for each member (about)", "B+ tree: bytes for each member (about)", "Skip list: all blocks", "B+ tree: all blocks"].map(stat);
    expect(get()).toEqual(["68", "27", "1,365", "20"]);
    expect(text()).toContain("(ZRANGE)113.23.5");
    expect(text()).toContain("(ZRANK)17.84");
    press("From low to high");
    const rising = get();
    expect(rising).toEqual(["68", "29", "1,365", "16"]);
  });
});
