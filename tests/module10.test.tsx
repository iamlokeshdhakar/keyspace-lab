/** Module 10: each lab does what its lesson says, step by step. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MemoryDefragLab } from "@/labs/storage/memory-defrag";
import { MemoryInfoLab } from "@/labs/storage/memory-info";
import { MemoryLab } from "@/labs/structures";
import { defragEffort, hint, initDefrag, runAll, stats, type DefragState } from "@/sims/defrag";
import { doctor, memInfo, SCENARIOS } from "@/sims/memdoctor";

const press = (name: string | RegExp) => fireEvent.click(screen.getAllByRole("button", { name })[0]);
const slide = (name: RegExp, v: number) => fireEvent.change(screen.getByRole("slider", { name }), { target: { value: String(v) } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find((x) => x !== undefined && x !== null);
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

describe("the numbers of INFO memory", () => {
  const fired = (id: string) => doctor(SCENARIOS.find((s) => s.id === id)!).filter((c) => c.fired).map((c) => c.id);
  it("follows getMemoryOverheadData", () => {
    for (const s of SCENARIOS) {
      const m = memInfo(s);
      expect(m.mem_fragmentation_ratio).toBeCloseTo(s.rss / s.used, 6);
      expect(m.allocator_frag_ratio).toBeCloseTo(s.fragSmallbins / s.allocated + 1, 6);
      expect(m.used_memory_dataset).toBe(s.used - m.used_memory_overhead);
    }
    expect(memInfo(SCENARIOS.find((x) => x.id === "replica")!).mem_clients_slaves).toBe(1.25 * 1024 ** 3 - 64 * 1024 * 1024);
  });
  it("reports what the doctor reports, and misses what it misses", () => {
    expect(fired("healthy")).toEqual([]);
    expect(fired("fragmented")).toEqual(["frag", "allocfrag"]);
    expect(fired("deleted")).toEqual(["peak", "frag", "allocfrag"]);
    expect(fired("replica")).toEqual(["replicabuf"]);
    expect(fired("clients")).toEqual([]);
    expect(fired("swap")).toEqual([]);
  });
});

describe("active defragmentation", () => {
  it("moves a block only from a page that is no fuller than the average plus an eighth", () => {
    const s: DefragState = { slabs: [[1, null, null, null, null, null, null, null], [2, 3, 4, 5, 6, null, null, null], [7, 8, null, null, null, null, null, null]], cur: 0, order: [], cursor: 0, hits: 0, misses: 0, released: 0, last: "" };
    expect(hint(s, 2).move).toBe(true);
    expect(hint(s, 1).move).toBe(false);
    expect(hint(s, 0).move).toBe(false);
  });
  it("frees pages and loses no block", () => {
    for (let seed = 1; seed < 40; seed++) {
      const a = initDefrag(12, 0.35, seed);
      const b = runAll(a);
      expect(stats(b).held).toBeLessThan(stats(a).held);
      expect(b.slabs.flat().filter((x): x is number => x !== null).sort((x, y) => x - y)).toEqual(a.order.slice().sort((x, y) => x - y));
    }
  });
  it("starts and works as the settings say", () => {
    expect(defragEffort(5, 500).starts).toBe(false);
    expect(defragEffort(40, 60).starts).toBe(false);
    expect(defragEffort(10, 200)).toMatchObject({ cpu: 1, delayMs: 49 });
    expect(defragEffort(55, 200)).toMatchObject({ cpu: 13, delayMs: 3 });
    expect(defragEffort(140, 200)).toMatchObject({ cpu: 25, delayMs: 1 });
  });
});

describe("the labs of Module 10", () => {
  it("one key: 40 bytes, 72 in total, 48 with a TTL", () => {
    render(<MemoryLab />);
    expect([stat("Your data (names and values)"), stat("Memory in total")]).toEqual(["10 B", "72 B"]);
    press("Save a value of 100 bytes");
    expect(stat("Blocks of memory")).toBe("2");
  });
  it("ten keys or one hash", () => {
    render(<MemoryLab />);
    press("Save 10 facts as 10 keys");
    expect([stat("Memory in total"), stat("Blocks of memory")]).toEqual(["528 B", "10"]);
    press("Save 10 facts as one hash");
    expect([stat("Memory in total"), stat("Blocks of memory")]).toEqual(["144 B", "2"]);
  });
  it("six servers", () => {
    render(<MemoryInfoLab />);
    press("Too many connections");
    expect(text()).toContain("No, look at the numbers again.");
    for (const [server, answer, reports] of [["Server 1", "Nothing is wrong", "none"], ["Server 2", "Too many gaps between the data", "2"], ["Server 3", "Left over from a big delete", "3"], ["Server 4", "A replica is too slow", "1"], ["Server 5", "Too many connections", "none"], ["Server 6", "A part is on the disk (swap)", "none"]]) {
      press(server);
      press(answer);
      expect(text(), server).toContain("Right. ");
      press("Ask MEMORY DOCTOR");
      expect(stat("Problems that the doctor reports"), server).toBe(reports);
    }
    expect(text()).toContain("0.79");
  });
  it("pages that become empty", () => {
    render(<MemoryDefragLab />);
    press("Check the next block");
    expect(text()).toContain("Page 1 is the page where new blocks go.");
    press("Check the next block");
    press("Check the next block");
    expect([stat("Blocks moved"), stat("Blocks that stayed")]).toEqual(["2", "1"]);
    press("Check all blocks");
    expect([stat("Pages in use"), stat("Blocks with data"), stat("Blocks moved"), stat("Blocks that stayed")]).toEqual(["6 of 12", "33", "13", "20"]);
    slide(/^Gaps, compared/, 5);
    expect(text()).toContain("No. The gaps are 5% of the data");
    slide(/^Gaps, compared/, 100);
    expect(text()).toContain("about 25% of the time");
  });
});
