/** Module 29: caching architectures, step by step as in the lessons. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CacheStrategyLab } from "@/labs/performance/cache-strategy";
import { StampedeLab } from "@/labs/performance/stampede";
import { C_STRATEGIES, cacheReducer, countStale, initCache, interleavings, isStale, raceSteps, replay, type CacheAction } from "@/sims/cacheStrategy";

const click = (name: string | RegExp, n = 1) => {
  for (let i = 0; i < n; i++) fireEvent.click(screen.getAllByRole("button", { name })[0]);
};
const pick = (label: string, v: string) => fireEvent.change(screen.getByRole("combobox", { name: label }), { target: { value: v } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find(Boolean);
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

describe("the ways", () => {
  const all: CacheAction[] = [{ type: "read" }, { type: "write" }, { type: "tick", seconds: 1 }, { type: "tick", seconds: 10 }];
  it("never gives an old price after 30 quiet seconds, and only write-behind loses changes", () => {
    for (const [way] of C_STRATEGIES)
      for (let n = 0; n < 4 ** 5; n++) {
        let s = initCache(way);
        for (let i = 0, x = n; i < 5; i++, x = Math.floor(x / 4)) s = cacheReducer(s, all[x % 4]);
        const crashed = cacheReducer(s, { type: "restart" });
        if (way !== "write-behind") expect(crashed.stats.lost).toBe(0);
        else expect(crashed.stats.lost).toBe(s.pending.length);
        for (let i = 0; i < 3; i++) s = cacheReducer(s, { type: "tick", seconds: 10 });
        const before = s.stats.stale;
        s = cacheReducer(s, { type: "read" });
        expect(s.stats.stale).toBe(before);
        expect(s.db.value).toBe(s.truth);
      }
  });
  it("counts the races as the lesson says", () => {
    expect(countStale("reader-writer", "delete")).toEqual({ stale: 1, total: 10 });
    expect(countStale("reader-writer", "delete", true)).toEqual({ stale: 3, total: 10 });
    expect(countStale("reader-writer", "versioned").stale).toBe(0);
    expect(countStale("two-writers", "delete")).toEqual({ stale: 0, total: 6 });
    expect(countStale("two-writers", "update").stale).toBe(2);
    expect(interleavings(3, 2)).toHaveLength(10);
  });
  it("has the answers of the challenge right", () => {
    const steps = raceSteps("reader-writer");
    expect(steps.map((x) => x.length)).toEqual([3, 2]);
    const old = (order: number[], versioned = false) => isStale(replay("reader-writer", order, versioned ? "versioned" : "delete"));
    expect([old([0, 0, 1, 1, 0]), old([0, 0, 0, 1, 1]), old([0, 1, 0, 1, 0]), old([0, 0, 1, 1, 0], true)]).toEqual([true, false, false, false]);
  });
});

describe("lesson: read and write strategies", () => {
  it("does what the steps say", () => {
    render(<CacheStrategyLab variant="strategies" />);
    click("Read the price", 2);
    click("Change the price");
    click("Read the price");
    expect([stat("Database reads"), stat("Old prices given")]).toEqual(["2", "0"]);
    pick("Way", "Write-around");
    click("Read the price");
    click("Change the price");
    click("Read the price");
    expect(stat("Old prices given")).toBe("1");
    click("Wait 10 seconds", 3);
    click("Read the price");
    expect(text()).toContain("price:42 = 101, for 30 more seconds");
    pick("Way", "Write-behind");
    click("Change the price", 2);
    click("Restart the cache");
    expect(stat("Saved changes that got lost")).toBe("2");
    expect(text()).toContain("price = 100");
    click("Reset");
    click("Stop the database");
    click("Change the price");
    expect(stat("Failed requests")).toBe("0");
    pick("Way", "Write-through");
    click("Stop the database");
    click("Change the price");
    expect(stat("Failed requests")).toBe("1");
    pick("Way", "Cache-aside");
    click("Read the price");
    click("Another program changes the database");
    click("Read the price");
    expect(stat("Old prices given")).toBe("1");
  });
});

describe("lesson: invalidation and consistency", () => {
  it("does what the steps say", () => {
    render(<CacheStrategyLab variant="race" />);
    click("Next step of A", 2);
    click("Next step of B", 2);
    click("Next step of A");
    expect(text()).toContain("It says 0, and the database says 1.");
    expect([stat("Possible orders of these steps"), stat("Orders that leave an old price")]).toEqual(["10", "1"]);
    click("It gets lost");
    expect(stat("Orders that leave an old price")).toBe("3");
    click("Write it with a version");
    expect(stat("Orders that leave an old price")).toBe("0");
    click("Two writers");
    click("Write the new price");
    click("Next step of B");
    click("Next step of C", 2);
    click("Next step of B");
    expect(text()).toContain("It says 1, and the database says 2.");
    click("Delete the copy");
    expect(stat("Orders that leave an old price")).toBe("0");
  });
});

describe("lesson: stampedes, negative caching and warming", () => {
  it("shows that early renewal is worse with many keys", () => {
    render(<StampedeLab variant="hot" />);
    pick("Number of keys", "200");
    expect(stat("Database queries")).toBe("2,879");
    click("Renew it early");
    expect(stat("Database queries")).toBe("5,470");
    click("Give the old value");
    expect([stat("Database queries"), stat("Old values given")]).toEqual(["400", "1,463"]);
    expect(Number(stat("Most in one second"))).toBeGreaterThan(100);
    expect(text()).toContain("100");
  });
});
