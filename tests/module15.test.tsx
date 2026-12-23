/** Module 15: each lab does what its lesson says, step by step. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DurabilityLab } from "@/labs/storage/durability";
import { DUR_DEFAULTS, evaluate } from "@/sims/durability";

const press = (name: string | RegExp) => fireEvent.click(screen.getAllByRole("button", { name })[0]);
const slide = (name: RegExp, v: number) => fireEvent.change(screen.getByRole("slider", { name }), { target: { value: String(v) } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent)[0];
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const row = (name: string) => [...document.querySelectorAll("tbody tr")].map((r) => [...r.querySelectorAll("td")].map((c) => c.textContent)).find((r) => r[0] === name);
const fits = () => [...document.querySelectorAll("tbody tr")].filter((r) => r.lastElementChild?.textContent === "Yes").map((r) => r.firstElementChild?.textContent);

describe("which way of saving fits", () => {
  it("calculates the example of the lesson", () => {
    const x = DUR_DEFAULTS;
    expect(evaluate(x, "rdb").restartSec).toBeCloseTo(4096 / 60, 1);
    expect(evaluate(x, "everysec").restartSec).toBeCloseTo(4096 / 60 + 4096e6 / 80 / 500000, 1);
    expect(evaluate(x, "rdb").lossSec).toBeCloseTo(300 + 2 * (4096 / 40), 1);
    // Small data: a rewrite starts only above 64 MB.
    expect(evaluate({ ...x, datasetGb: 0.01, rdbRatio: 1 }, "everysec").restartSec).toBeCloseTo(10.24 / 60 + ((64 - 10.24) * 1e6) / 80 / 500000, 3);
  });
  it("answers the four steps of the first lesson", () => {
    render(<DurabilityLab />);
    expect(fits()).toEqual(["Log, always", "Log, everysec", "Snapshots and log, everysec"]);
    expect(row("Snapshots")?.[1]).toBe("8 minutes");
    press("Only Redis stops");
    expect(fits()).toContain("Log, no");
    press("Payments");
    expect(fits()).toEqual(["Log, always"]);
    press("Big and busy");
    expect(fits()).toEqual([]);
    expect(row("Snapshots")?.[2]).toBe("11 minutes");
    expect(text()).toContain("No way of saving can do both.");
  });
  it("shows what the second file costs", () => {
    render(<DurabilityLab />);
    expect(row("Log, everysec")?.slice(1, 4)).toEqual(["2 seconds", "3 minutes", "2.8 GB"]);
    expect(row("Snapshots and log, everysec")?.slice(1, 4)).toEqual(["2 seconds", "3 minutes", "39 GB"]);
    slide(/^Time between snapshots/, 60);
    expect(row("Snapshots and log, everysec")?.slice(1, 4)).toEqual(["2 seconds", "3 minutes", "6.7 GB"]);
  });
});

describe("a backup while Redis works", () => {
  it("holds the moment of the seal", () => {
    render(<DurabilityLab variant="backup" />);
    press("BACKUP START");
    press("BACKUP SEAL");
    expect(text()).toContain("No backup ready to seal (must be in the incrementing state)");
    press("Wait until the base file is ready");
    press("Clients add 100 keys");
    press("Clients add 100 keys");
    press("BACKUP SEAL");
    expect(stat("Keys in the finished backup")).toBe("1,200");
    press("Clients add 100 keys");
    expect([stat("Keys on the server"), stat("Keys in the finished backup")]).toEqual(["1,300", "1,200"]);
    press("Copy the files to another computer");
    press("BACKUP CLEANUP");
    expect([stat("Keys in your copy"), stat("Answer of BACKUP STATUS")]).toEqual(["1,200", "idle"]);
  });
});
