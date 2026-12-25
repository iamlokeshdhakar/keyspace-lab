/** Module 30: from a requirement to a data model, step by step as in the lesson. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WatchingLab } from "@/labs/types/watching";
import { initWatch, truth, watchReducer, zcount, type WatchAction } from "@/sims/watching";

const click = (name: string | RegExp, n = 1) => {
  for (let i = 0; i < n; i++) fireEvent.click(screen.getAllByRole("button", { name })[0]);
};
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find(Boolean);
const both = () => [stat("Really watching"), stat("Counter: GET viewers:7"), stat("Sorted set: ZCOUNT of the last minute")];

describe("lesson: from a requirement to a data model", () => {
  it("does what the steps say", () => {
    render(<WatchingLab />);
    click("Somebody opens the lesson", 3);
    expect(both()).toEqual(["3", "3", "3"]);
    click("A laptop runs out of battery");
    click("Wait 30 seconds", 2);
    expect(both()).toEqual(["2", "3", "2"]);
    click("The first message comes twice");
    expect(both()).toEqual(["2", "4", "2"]);
    click("Stop the clean-up job");
    click("A laptop runs out of battery");
    click("Wait 30 seconds", 2);
    expect(both()).toEqual(["1", "4", "1"]);
    expect(stat("Members in the sorted set")).toBe("2");
  });
  it("is right again after a quiet minute, whatever happened before", () => {
    const all: WatchAction[] = [{ type: "join" }, { type: "leave" }, { type: "crash" }, { type: "again" }, { type: "wait" }, { type: "sweeper" }];
    for (let n = 0; n < 6 ** 5; n++) {
      let s = initWatch();
      for (let i = 0, x = n; i < 5; i++, x = Math.floor(x / 6)) s = watchReducer(s, all[x % 6]);
      s = watchReducer(watchReducer(s, { type: "wait" }), { type: "wait" });
      expect(zcount(s)).toBe(truth(s));
    }
  });
});
