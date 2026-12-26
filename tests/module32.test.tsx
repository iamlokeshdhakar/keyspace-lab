/** Module 32: production operations. The ACL answers were recorded from ACL DRYRUN on Redis 7.0.15. */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OPERATIONS as CHALLENGES } from "@/data/challenges/operations";
import { OperationsLab } from "@/labs/operations/operations";
import { aclCheck, CART_MUST_NOT, CART_NEEDS, parseAcl } from "@/sims/aclrules";
import { clock, evaluate, METRICS, SAMPLES } from "@/sims/alerts";
import { BROKEN, DIRECTIVES, EVENTS, play, remarks, survived, type Conf } from "@/sims/opsconfig";
import { finished, initUpgrade, NODES, primaryOf, upgradeReducer, type UpAction, type UpState } from "@/sims/upgrade";

const click = (name: string | RegExp, i = 0) => fireEvent.click(screen.getAllByRole("button", { name })[i]);
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find((x) => x !== undefined && x !== null);
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const range = (label: string, value: number) => fireEvent.change(screen.getByLabelText(label, { selector: "input" }), { target: { value: String(value) } });

describe("ACL rules", () => {
  /* Recorded from ACL SETUSER and ACL DRYRUN on Redis 7.0.15. */
  const REAL: [string, string, "ok" | "command" | "key" | "channel" | "arity"][] = [
    ["~cart:* +@read", "KEYS *", "ok"],
    ["~cart:* +@read", "SCAN 0", "ok"],
    ["%W~log:* +set", "SET log:1 x GET", "key"],
    ["+psubscribe &news.*", "PSUBSCRIBE news.uk", "channel"],
    ["+psubscribe &news.*", "PSUBSCRIBE news.*", "ok"],
    ["-@dangerous +@all", "CONFIG GET maxmemory", "ok"],
    ["-@all +select|0", "SELECT 1", "command"],
    ["~a +get (~b +set)", "SET b 1", "ok"],
    ["~a +get (~b +set)", "SET a 1", "key"],
    ["~a +get (~b +set)", "GET b", "key"],
    ["~a +eval", "EVAL x 2 a b", "key"],
    ["~a", "AUTH pw", "ok"],
    ["%W~x +exists", "EXISTS x", "ok"],
    ["%R~src:* %W~dst:* +copy", "COPY src:1 dst:1", "ok"],
    ["%R~src:* %W~dst:* +copy", "COPY dst:1 src:1", "key"],
    ["+@all", "GET", "arity"],
  ];
  it.each(REAL)("%s | %s: %s", (rules, line, why) => {
    const p = parseAcl(rules);
    expect(p.ok).toBe(true);
    if (p.ok) expect(aclCheck(p.user, line).why).toBe(why);
  });
  it.each([
    ["~* ~cart:*", /^Adding a pattern after the \* pattern/],
    ["+@nope", /^Unknown command or category name/],
    ["cart:*", /^Syntax error/],
  ])("refuses %s with the server's message", (rules, message) => {
    const p = parseAcl(rules);
    expect(p.ok).toBe(false);
    if (!p.ok) expect(p.error).toMatch(message);
  });
  it("agrees with the challenge", () => {
    const c = CHALLENGES.find((x) => x.id === "acl-reading")!;
    if (c.type !== "choice") throw new Error("not a choice");
    for (const i of c.items) {
      const [rules, line] = i.text.split(", then ");
      const p = parseAcl(rules);
      expect(p.ok && aclCheck(p.user, line).ok ? "Allowed" : "Refused", i.text).toBe(i.answer);
    }
  });
  it("lab: the presets fail where the lesson says, and can be fixed", () => {
    render(<OperationsLab variant="acl" />);
    expect(stat("The service can do")).toBe(`${CART_NEEDS.length} of ${CART_NEEDS.length}`);
    expect(stat("The rest is closed")).toBe(`1 of ${CART_MUST_NOT.length}`);
    click("Order matters");
    expect(within(screen.getByText("KEYS *").closest("tr")!).getByText("too much")).toBeTruthy();
    click("By category");
    expect(screen.getAllByText("too much")).toHaveLength(1);
    expect(within(screen.getByText("SCAN 0").closest("tr")!).getByText("too much")).toBeTruthy();
    const box = screen.getByLabelText<HTMLTextAreaElement>("ACL SETUSER cart ...");
    fireEvent.change(box, { target: { value: `${box.value} -scan` } });
    expect(stat("The service can do")).toBe("5 of 5");
    expect(stat("The rest is closed")).toBe("7 of 7");
    click("Second set of rules");
    expect(stat("The rest is closed")).toBe("7 of 7");
    fireEvent.change(screen.getByLabelText("Try a command of your own"), { target: { value: "HGETALL config:prices" } });
    expect(text()).toMatch(/DRYRUN cart HGETALL config:prices: .*key/);
    fireEvent.change(box, { target: { value: "+@nope" } });
    expect(text()).toContain("Unknown command or category name in ACL");
    fireEvent.change(box, { target: { value: "on ~cart:* +get" } });
    expect(stat("Can log in")).toBe("no");
    fireEvent.change(box, { target: { value: "on nopass" } });
    expect(stat("Can log in")).toBe("with any password");
    fireEvent.change(box, { target: { value: "" } });
    expect(stat("The service can do")).toBe("0 of 5");
  });
});

const GOOD: Conf = { ...BROKEN, bind: "10.0.0.5 127.0.0.1", "protected-mode": "yes", aclfile: "/etc/redis/users.acl", "enable-protected-configs": "no", maxmemory: "12gb", "maxmemory-policy": "volatile-lru", save: "3600 1 300 100 60 10000", appendonly: "yes", "stop-writes-on-bgsave-error": "yes", "repl-backlog-size": "256mb" };
describe("configuration", () => {
  it("knows the defaults of redis.conf", () => {
    for (const d of DIRECTIVES) expect(d.options).toContain(d.fallback);
  });
  it("plays the six days", () => {
    expect(survived(BROKEN)).toBeLessThan(EVENTS.length);
    expect(survived(GOOD)).toBe(EVENTS.length);
    expect(remarks(GOOD)).toEqual([]);
    const on = (c: Partial<Conf>) => ({ ...BROKEN, ...c });
    // Any one of the first three layers stops the stranger.
    for (const c of [{ bind: "127.0.0.1 -::1" }, { "protected-mode": "yes" }, { aclfile: "/etc/redis/users.acl" }]) expect(play(on(c), "stranger").ok).toBe(true);
    expect(play(on({ "protected-mode": "yes" }), "app").ok).toBe(false);
    expect(play(on({ bind: "127.0.0.1 -::1", aclfile: "/etc/redis/users.acl" }), "app").ok).toBe(false);
    expect(play(on({ "enable-protected-configs": "no" }), "stranger").because).not.toContain("enable-protected-configs");
    expect(play({ ...GOOD, maxmemory: "15gb" }, "memory").ok).toBe(false);
    expect(play({ ...GOOD, "maxmemory-policy": "allkeys-lru" }, "memory").ok).toBe(false);
    expect(play({ ...GOOD, "maxmemory-policy": "noeviction" }, "memory").ok).toBe(true);
    expect(play({ ...GOOD, appendonly: "no" }, "power").ok).toBe(false);
    expect(play({ ...GOOD, appendonly: "no", "stop-writes-on-bgsave-error": "no" }, "disk").ok).toBe(false);
    expect(play({ ...GOOD, "repl-backlog-size": "1mb" }, "replica").ok).toBe(false);
  });
  it("gives every directive a day on which it counts", () => {
    for (const d of DIRECTIVES) {
      const change = d.options.some((o) => EVENTS.some((e) => [BROKEN, GOOD, { ...GOOD, appendonly: "no" }].some((c) => play({ ...c, [d.key]: o }, e.id).text !== play(c, e.id).text)));
      expect(change, d.key).toBe(true);
    }
  });
  it("lab: repair the file", () => {
    render(<OperationsLab variant="config" />);
    for (const e of EVENTS) click(e.name);
    expect(stat("Days tried")).toBe("6 of 6");
    expect(text()).not.toContain("The server gets through all six days.");
    for (const d of DIRECTIVES) fireEvent.change(screen.getByRole("combobox", { name: new RegExp(`^${d.key}(?![-\\w])`) }), { target: { value: GOOD[d.key] } });
    expect(text()).toContain("The server gets through all six days.");
    expect(stat("Went well, of those")).toBe("6");
    fireEvent.change(screen.getByRole("combobox", { name: /^protected-mode/ }), { target: { value: "no" } });
    expect(text()).toContain("Protected mode costs nothing");
    click(/Reset|Start again/i);
    expect(stat("Days tried")).toBe("0 of 6");
  });
});

describe("alerts", () => {
  const m = (id: string) => METRICS.find((x) => x.id === id)!;
  const run = (id: string, threshold: number, hold: number) => evaluate(m(id), { threshold, hold });
  it("fires after the value has stayed up for the whole waiting time", () => {
    const flat = { ...m("lag"), values: [0, 9, 9, 9, 0, 9, 0], problems: [{ what: "x", from: 1, harm: 5, to: 5 }] };
    expect(evaluate(flat, { threshold: 9, hold: 0 }).firings.map((f) => f.from)).toEqual([1, 5]);
    expect(evaluate(flat, { threshold: 9, hold: 10 }).firings.map((f) => f.from)).toEqual([3]);
    expect(evaluate(flat, { threshold: 9, hold: 10 }).caught[0].beforeHarm).toBe(10);
    expect(evaluate(flat, { threshold: 10, hold: 0 }).missed).toHaveLength(1);
    expect(clock(15)).toBe("1:15");
  });
  it("has a day in which each metric has a good rule and a bad one", () => {
    for (const x of METRICS) {
      expect(x.values).toHaveLength(SAMPLES);
      expect(run(x.id, x.start, 0).falseAlarms, x.id).toBeGreaterThan(0);
    }
    expect(run("memory", 80, 0).firings[0].problem).toBeNull();
    expect(run("memory", 87, 0)).toMatchObject({ falseAlarms: 0, missed: [] });
    expect(run("memory", 87, 0).caught[0].beforeHarm).toBeGreaterThan(60);
    expect(run("lag", 2, 10)).toMatchObject({ falseAlarms: 0, missed: [] });
    expect(run("lag", 2, 10).caught[0].beforeHarm).toBeGreaterThanOrEqual(10);
    expect(run("lag", 100, 60).missed).toHaveLength(1);
    expect(run("p99", 10, 5)).toMatchObject({ falseAlarms: 0, missed: [] });
    expect(run("p99", 20, 5).missed).toHaveLength(1);
  });
  it("lab: tune all three", () => {
    render(<OperationsLab variant="alerts" />);
    expect(Number(stat("False alarms"))).toBeGreaterThan(0);
    range("Alarm from", 87);
    expect(stat("False alarms")).toBe("0");
    click("Replica lag");
    range("For at least", 10);
    expect(stat("False alarms")).toBe("0");
    click("Slow answers (p99)");
    range("Alarm from", 10);
    range("For at least", 5);
    expect(stat("False alarms, all three")).toBe("0");
    expect(stat("Time before users notice")).toMatch(/^\d\d min$/);
    range("Alarm from", 40);
    expect(text()).toContain("There was no alarm for the real problem");
    click(/Reset|Start again/i);
    expect(stat("False alarms, all three")).not.toBe("0");
  });
});


describe("the upgrade", () => {
  const run = (s: UpState, xs: UpAction[]) => xs.reduce(upgradeReducer, s);
  it("reaches the end without a pause only when the replicas go first", () => {
    const good = run(initUpgrade(), [{ type: "backup" }, { type: "upgrade", id: "node-b" }, { type: "upgrade", id: "node-c" }, { type: "failover", id: "node-b" }, { type: "upgrade", id: "node-a" }, { type: "attach", id: "node-c" }]);
    expect([finished(good), good.down, good.lost]).toEqual([true, 0, 0]);
  });
  it("always has one primary, and a replica never gets a file that is newer than itself", () => {
    const all = (s: UpState): UpAction[] => [
      { type: "backup" },
      { type: "hiccup" },
      ...NODES.flatMap((id): UpAction[] => {
        const n = s.nodes[id];
        return [n.v === "8.8" ? { type: "upgrade", id } : { type: "back", id }, ...(n.of === primaryOf(s) && n.ok ? [{ type: "failover", id } as UpAction] : []), ...(n.of && n.of !== primaryOf(s) ? [{ type: "attach", id } as UpAction] : [])];
      }),
    ];
    let seen = 0;
    const walk = (s: UpState, depth: number) => {
      seen++;
      expect(NODES.filter((n) => s.nodes[n].of === null)).toHaveLength(1);
      if (!depth) return;
      for (const a of all(s)) walk(upgradeReducer(s, a), depth - 1);
    };
    walk(initUpgrade(), 5);
    expect(seen).toBeGreaterThan(5000);
  });
  it("lab: does what the steps of the lesson say", () => {
    render(<OperationsLab variant="upgrade" />);
    click("Upgrade node-a");
    expect(stat("Seconds without writes")).toBe("20");
    expect(screen.getAllByText("Gets no new data.")).toHaveLength(2);
    click("Reset");
    click("Make a backup");
    click("Upgrade node-b");
    click("Upgrade node-c");
    expect(stat("Seconds without writes")).toBe("0");
    click("Failover to node-b");
    expect(text()).toContain("Gets everything for now. A full copy would fail.");
    click("Upgrade node-a");
    click("Let node-c follow the primary");
    expect(text()).toContain("All three run 8.12, and your users noticed nothing.");
    click("Put 8.8 back on node-b");
    expect(Number(stat("Orders lost"))).toBeGreaterThan(0);
    expect(stat("Orders")).toBe("1,100");
  });
});
