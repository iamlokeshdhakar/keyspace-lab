/** Module 13: each lab does what its lesson says, step by step. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RdbLab } from "@/labs/persistence";
import { RdbFileLab } from "@/labs/storage/rdb-file";
import { RdbRestoreLab } from "@/labs/storage/rdb-restore";
import { hex, intact, rdbFile } from "@/sims/rdbfile";

const press = (name: string | RegExp) => fireEvent.click(screen.getAllByRole("button", { name })[0]);
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent)[0];
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");

describe("the file dump.rdb", () => {
  // Written by a Redis 7.0.15 server with SAVE.
  const REAL = "524544495330303130fa0972656469732d76657206372e302e3135fa0a72656469732d62697473c040fa056374696d65c26e852a6bfa08757365642d6d656dc238b60e00fa08616f662d62617365c000fe00fb06010006766973697473c1b0040003626967c2a08601000004636974790450756e6500046c6561640330303700036e6567c0f9fc00b4c5dab801000000056f66666572046c616d70ff607ab8d862d051de";
  it("has the same bytes as the file of a real server", () => {
    const parts = rdbFile(
      [["visits", "1200"], ["big", "100000"], ["city", "Pune"], ["lead", "007"], ["neg", "-7"], ["offer", "lamp"]].map(([key, value]) => ({ key, value, expireAt: key === "offer" ? 1893456000000 : null })),
      { version: "0010", facts: [["redis-ver", "7.0.15"], ["redis-bits", "64"], ["ctime", String(0x6b2a856e)], ["used-mem", String(0x0eb638)], ["aof-base", "0"]] },
    );
    const all = parts.flatMap((p) => p.bytes);
    expect(hex(all).replaceAll(" ", "").toLowerCase()).toBe(REAL);
    expect(intact(all)).toBe(true);
    all[100] ^= 1;
    expect(intact(all)).toBe(false);
  });
  it("shows the four steps of the lesson", () => {
    render(<RdbFileLab />);
    expect(text()).toContain("00 04 63 69 74 79 04 50 75 6E 65");
    expect(text()).toContain("00 06 76 69 73 69 74 73 C1 B0 04");
    expect(text()).toContain("FB 03 01");
    expect(stat("Checksum")).toBe("fits");
    fireEvent.click(screen.getByRole("checkbox"));
    press("Add this key");
    expect(text()).toContain("FB 04 02");
    press("Damage one byte");
    expect(stat("Checksum")).toBe("does not fit");
  });
});

describe("a backup", () => {
  const memory = () => stat("Keys in memory");
  it("is lost with a normal stop, and comes back with NOSAVE", () => {
    render(<RdbRestoreLab />);
    for (const b of ["Copy the backup into the folder", "Stop Redis (SHUTDOWN)", "Start Redis"]) press(b);
    expect([memory(), stat("Keys in dump.rdb, in the folder of Redis")]).toEqual(["0", "0"]);
    press("Reset");
    for (const b of ["Stop without saving (SHUTDOWN NOSAVE)", "Copy the backup into the folder", "Start Redis"]) press(b);
    expect(memory()).toBe("500");
    press("Reset");
    for (const b of ["Stop without saving (SHUTDOWN NOSAVE)", "Copy the backup into the folder", "Change appendonly to yes", "Start Redis"]) press(b);
    expect([memory(), stat("Keys in dump.rdb, in the folder of Redis")]).toEqual(["0", "500"]);
    press("Stop Redis (SHUTDOWN)");
    expect(stat("Keys in dump.rdb, in the folder of Redis")).toBe("0");
  });
});

describe("save, change, crash", () => {
  it("follows the steps of the first lesson", () => {
    render(<RdbLab />);
    press("Crash the server");
    press("Start the server again");
    expect(document.querySelector(".verdict")?.textContent).toMatch(/^Lost, or back to an older value: k1, .*k16\.$/);
    press("Reset");
    press("Save a snapshot (BGSAVE)");
    press("Finish the save");
    press("Crash the server");
    press("Start the server again");
    expect(text()).toContain("Nothing was lost.");
    press("Make 10 changes");
    press("Crash the server");
    press("Start the server again");
    expect(document.querySelector(".verdict")?.textContent?.split(",")).toHaveLength(11);
  });
});
