/** Module 19: the incident room and the lab with expired keys, step by step as in the lessons. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { IncidentLab } from "@/labs/performance/incident";
import { StampedeLab } from "@/labs/performance/stampede";
import { applyFix, FIXES, health, healthy, makeWorld, type CauseId, type FixId, type IncidentKind } from "@/sims/incident";
import { DEFAULT_STAMPEDE, runStampede } from "@/sims/stampede";

const press = (name: string | RegExp) => fireEvent.click(screen.getAllByRole("button", { name })[0]);
const pick = (label: RegExp, part: string) => {
  const box = screen.getByRole("combobox", { name: label });
  const o = [...box.querySelectorAll("option")].find((x) => x.textContent!.includes(part))!;
  fireEvent.change(box, { target: { value: o.textContent } });
};
const solve = (cause: string, fix: string) => {
  pick(/^What is the cause/, cause);
  pick(/^What do you do/, fix);
  press("Do it");
};
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent)[0];
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

describe("the incident room", () => {
  it("has a fix for every cause, and the wrong ones don't help", () => {
    const right: Partial<Record<CauseId, FixId[]>> = { "big-read": ["fields"], "big-del": ["unlink"], hot: ["local", "replicas"], pool: ["pool"], leak: ["timeout"], script: ["steps"], network: ["local", "replicas", "smaller"] };
    const seen = new Set<CauseId>();
    for (const kind of ["bigkey", "hotkey", "connections", "overload", "mixed"] as IncidentKind[])
      for (let seed = 1; seed <= 20; seed++) {
        const w = makeWorld(kind, seed);
        seen.add(w.cause);
        expect(healthy(health(w))).toBe(false);
        const good = FIXES.map(([f]) => f).filter((f) => {
          const h = health(applyFix(w, f).world);
          return healthy(h) && h.minutesToLimit === null;
        });
        expect(good, `${kind} ${seed} ${w.cause}`).toEqual(right[w.cause]);
      }
    expect(seen.size).toBe(7);
  });
  it("shows a big key that is deleted, and then one that is read", () => {
    render(<IncidentLab variant="bigkey" />);
    press("SLOWLOG GET 3");
    press("redis-cli --bigkeys");
    expect(text()).toMatch(/DEL tmp:import:/);
    solve("Deleting a very big key", "Add two replicas");
    expect(text()).toContain("You found the cause.");
    expect(text()).toContain("People still notice it.");
    press("Next incident");
    press("SLOWLOG GET 3");
    expect(text()).toMatch(/HGETALL (catalog:all|menu:v2|prices:eu)/);
    solve("reads all of a very big key", "Read only the fields");
    expect(text()).toContain("Fixed. You needed 1 command.");
  });
  it("shows a hot key behind an empty slow log", () => {
    render(<IncidentLab variant="hotkey" />);
    press("SLOWLOG GET 3");
    expect(text()).toContain("(empty array)");
    press(/^HOTKEYS/);
    expect(Number(/by-cpu-time-us: \S+ \d+ +\(([\d.]+)%\)/.exec(text())![1])).toBeCloseTo(70, -1);
    solve("One key is read more often", "Keep eight copies");
    expect(text()).toContain("People still notice it.");
    press("Next incident");
    solve("One key is read more often", "Keep the busiest key in the program");
    expect(text()).toContain("Fixed.");
  });
  it("tells forgotten connections from pools that are too big", () => {
    render(<IncidentLab variant="connections" />);
    press("CLIENT LIST");
    expect(text()).toContain("name=report-job");
    solve("never closes them", "maxclients 20000");
    expect(text()).toContain("not able to handle the specified number of clients");
    press("Next incident");
    press("CLIENT LIST");
    expect(text()).not.toContain("report-job");
    solve("The pools want more", "pool of 40");
    expect(text()).toContain("Fixed.");
    press("Next incident");
    solve("never closes them", "pool of 40");
    const min = Number(/in about (\d+) minutes the limit/.exec(text())![1]);
    expect(Math.abs(min - 120)).toBeLessThan(15);
  });
  it("finds the full line and the script", () => {
    render(<IncidentLab variant="overload" />);
    press("INFO stats");
    expect(text()).toContain("instantaneous_output_kbps:122070");
    press("SLOWLOG GET 3");
    expect(text()).toContain("(empty array)");
    solve("The network is full", "Compress the big value");
    expect(text()).toContain("Fixed.");
    press("Next incident");
    press("SLOWLOG GET 3");
    expect(text()).toMatch(/EVAL \w+\.lua/);
    solve("A long script", "Cut the script");
    expect(text()).toContain("Fixed.");
  });
});

describe("when keys expire", () => {
  const run = (x: object) => runStampede({ ...DEFAULT_STAMPEDE, ...x });
  it("has the numbers of the lessons", () => {
    const none = run({});
    expect([none.dbQueries, Math.round(none.max / 100)]).toEqual([206, 11]);
    expect([run({ strategy: "lock" }).dbQueries, run({ strategy: "swr" }).dbQueries, run({ strategy: "swr" }).waited, run({ strategy: "swr" }).stale]).toEqual([2, 2, 0, 210]);
    expect(run({ strategy: "early" }).dbQueries).toBe(10);
    const many = run({ keys: 200 });
    expect([many.dbQueries, many.gaveUp]).toEqual([2879, 2329]);
    expect(run({ keys: 200, strategy: "jitter" }).dbQueries).toBe(621);
    expect(Math.round(run({ keys: 200, strategy: "jitter" }).max)).toBe(161);
    expect(run({ keys: 200, strategy: "lock" }).dbQueries).toBe(483);
  });
  it("stops questions for things that don't exist", () => {
    render(<StampedeLab variant="penetration" />);
    const q = () => stat("Database queries");
    expect(q()).toBe("12,713");
    press("Yes, for 5 s");
    expect(q()).toBe("490");
    press("Always different ones");
    expect(q()).toBe("12,713");
    press("Filter, wrong in 1%");
    expect(q()).toBe("200");
  });
});
