/** Module 17: the line in front of the main thread, step by step as in the lessons. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EventLoopLab } from "@/labs/distributed";
import { advance, busyWithJob, initLine, JOBS, send, type JobId } from "@/sims/waitline";

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent)[0];
const choose = (part: string) => {
  const o = screen.getAllByRole("option").find((x) => x.textContent!.includes(part))!;
  fireEvent.change(screen.getByRole("combobox"), { target: { value: o.textContent } });
};
const whole = (id: JobId) => {
  let s = send(initLine(), id);
  while (busyWithJob(s)) s = advance(s, 1);
  return advance(s, 200);
};

describe("a long job in the line", () => {
  it("lets ten commands wait behind KEYS", () => {
    render(<EventLoopLab variant="line" />);
    press("Send the long job");
    press("10 ms later");
    press("10 ms later");
    expect(screen.getByText("Waiting: 10")).toBeTruthy();
    press("100 ms later");
    expect(Number.parseFloat(stat("Longest GET")!)).toBeCloseTo(72, 0);
    expect(stat("State of the long job")).toBe("done after 73 ms");
  });
  it("keeps everybody quick with SCAN", () => {
    render(<EventLoopLab variant="line" />);
    choose("SCAN in 1,000 steps");
    press("Send the long job");
    for (let i = 0; i < 8; i++) press("100 ms later");
    expect(Number.parseFloat(stat("Longest GET")!)).toBeLessThan(0.52);
    expect(stat("GET commands over 5 ms")).toBe("0");
    expect(Number.parseInt(stat("State of the long job")!.replace("done after ", ""))).toBeCloseTo(700, -1);
  });
  it("hands the memory to the background thread with UNLINK", () => {
    render(<EventLoopLab variant="line" />);
    choose("UNLINK");
    press("Send the long job");
    press("10 ms later");
    expect(screen.getByText(/frees the memory/)).toBeTruthy();
    expect(stat("GET commands over 5 ms")).toBe("0");
    press("100 ms later");
    press("100 ms later");
    expect(screen.queryByText(/frees the memory/)).toBeNull();
  });
  it("agrees with the numbers in the lessons", () => {
    expect(whole("del").worst).toBeCloseTo(159, 0);
    expect(whole("script").worst).toBeGreaterThan(1950);
    expect(whole("scripts").worst).toBeLessThan(1.32);
    expect(JOBS.scan.pieces * JOBS.scan.ms).toBe(500);
    // Nothing gets lost: every GET that was sent is answered or still waits.
    const s = advance(send(initLine(), "keys"), 40);
    expect(s.answered + s.queue.length + (s.run && !s.run.job ? 1 : 0)).toBe(s.sent);
  });
});
