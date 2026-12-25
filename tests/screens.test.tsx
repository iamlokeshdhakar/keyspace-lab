import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { describe, expect, it } from "vitest";
import { ChallengeCard } from "@/components/Challenge";
import { LessonScreen } from "@/components/Lesson";
import { Shell } from "@/components/Shell";
import { CHALLENGES, type ChoiceChallenge, type OrderChallenge, type TerminalChallenge } from "@/data/challenges";
import { LABS } from "@/data/labs";
import { content } from "@/lib/content";
import { setReading } from "@/lib/reading";
import Explorer from "@/components/architecture/Explorer";
import { ArchitectureScreen, ArchitectureSourcesScreen, ArchitectureTextScreen } from "@/screens/Architecture";
import { AboutScreen } from "@/screens/About";
import { HomeScreen } from "@/screens/Home";
import { LearnScreen } from "@/screens/Learn";
import { ModuleScreen } from "@/screens/Module";
import { isReady, MODULES } from "@/data/curriculum";
import { pathIndex } from "@/lib/path";
import { ChallengesScreen, InternalsScreen, LabScreen, LabsScreen, PlaygroundScreen, ProjectsScreen } from "@/screens/Lists";
import { ProgressScreen } from "@/screens/Progress";
import { ReferenceScreen } from "@/screens/Reference";
import { EXAMPLE, RateLimiterScreen, stateBytes } from "@/screens/RateLimiter";
import { runLimiter } from "@/sims/ratelimit";

const text = () => document.body.textContent ?? "";
const click = (name: string | RegExp, i = 0) => fireEvent.click(screen.getAllByRole("button", { name })[i]);
const settle = () => waitFor(() => expect(text()).not.toContain("Loading the lab"), { timeout: 5000 });
async function audit(node: Element) {
  const r = await axe.run(node, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 140)).join(" | ")}`);
}
const saved = () => JSON.parse(localStorage.getItem("keyspace-lab:v1") ?? "{}");

describe("lessons", () => {
  for (const l of content.lessons)
    it(l.id, async () => {
      setReading("page");
      const { container } = render(<LessonScreen lesson={l} baseline={content.baseline} />);
      await settle();
      expect(screen.getByRole("heading", { level: 1 }).textContent?.replace(/\.$/, "")).toBe(l.title.replace(/\.$/, ""));
      // Leftover markup means a block or an inline mark wasn't parsed.
      const clone = container.cloneNode(true) as HTMLElement;
      clone.querySelectorAll("code, pre, .mono, .lab, .term, .word, .byte").forEach((n) => n.remove());
      expect(clone.textContent).not.toMatch(/\*\*|:::|\]\(|`/);
      const labs = l.sections.flatMap((s) => s.blocks).filter((b) => b.t === "lab").length;
      expect(container.querySelectorAll(".lab")).toHaveLength(labs);
      expect(await audit(container)).toEqual([]);
    });
});

describe("knowledge check and progress", () => {
  it("saves the score, marks the lesson and offers the next one", async () => {
    const l = content.lessons[0];
    render(<LessonScreen lesson={l} baseline="8.12.2" />);
    await settle();
    const qs = l.sections.flatMap((s) => s.blocks).flatMap((b) => (b.t === "quiz" ? b.questions : []));
    const plain = (s: string) => s.replace(/[`*]/g, "");
    qs.forEach((q, i) => {
      const want = q.options.find((o) => (i === 0 ? !o.ok : o.ok))!;
      const el = [...document.querySelectorAll<HTMLButtonElement>(".opt")].find((b) => b.textContent?.includes(plain(want.text)) && b.getAttribute("aria-disabled") !== "true")!;
      fireEvent.click(el);
      expect(text()).toContain(plain(q.why).slice(0, 30));
      // The first answer is wrong. "Read these again" knows it at once, not only after the last question.
      if (i === 0) expect(saved().quiz[l.id]).toEqual({ right: 0, total: 1 });
    });
    expect(saved().quiz[l.id]).toEqual({ right: qs.length - 1, total: qs.length });
    click("Mark as finished");
    expect(saved().done[l.id]).toBeGreaterThan(0);
    expect(saved().last).toBe(l.id);
    expect(document.querySelector(`a.btn[href*="${content.lessons[1]!.id}"]`)?.textContent).toMatch(/^Next: /);
    render(<ProgressScreen />);
    expect(text()).toContain(`${qs.length - 1} of ${qs.length} right in the questions`);
    expect(text()).toContain("Continue:");
    click("Remove my progress");
    click("Yes, remove it");
    expect(localStorage.getItem("keyspace-lab:v1")).toBeNull();
    expect(text()).toContain("Nothing here yet.");
  });
});

describe("challenges in the page", () => {
  const byType = <T,>(t: string) => CHALLENGES.filter((c) => c.type === t) as T[];
  it("terminal tasks light up and are remembered", () => {
    for (const c of byType<TerminalChallenge>("terminal").filter((x) => x.id !== "lazy-expire")) {
      const { unmount } = render(<ChallengeCard id={c.id} />);
      expect(text()).not.toContain("You have reached everything on the list");
      const box = screen.getByLabelText("Redis command");
      for (const line of c.solution) {
        fireEvent.change(box, { target: { value: line } });
        fireEvent.submit(box.closest("form")!);
      }
      expect(text(), c.id).toContain("You have reached everything on the list");
      expect(saved().challenges[c.id], c.id).toBeGreaterThan(0);
      click("Start over");
      expect(text()).not.toContain("You have reached everything on the list");
      click("Show a hint");
      click("Show a solution");
      expect(screen.getByRole("button", { name: "Hide the hint" }).getAttribute("aria-expanded")).toBe("true");
      unmount();
    }
  });
  it("answers are checked", () => {
    const { unmount } = render(<ChallengeCard id="resp-length" />);
    const box = screen.getByLabelText("Your answer");
    click("Check");
    expect(text()).toContain("Type your answer in the box first.");
    fireEvent.change(box, { target: { value: "23 KB" } });
    click("Check");
    expect(text()).toContain("Type only the number, in bytes.");
    fireEvent.change(box, { target: { value: "7" } });
    click("Check");
    expect(text()).toContain("Not yet.");
    click("Show the answer");
    expect(document.activeElement?.textContent).toContain("The answer is 23.");
    expect(saved().challenges).toBeUndefined();
    fireEvent.change(box, { target: { value: "23 bytes" } });
    click("Check");
    expect(text()).toContain("Correct.");
    expect(saved().challenges["resp-length"]).toBeGreaterThan(0);
    unmount();
  });
  it("choices and sequences are checked", () => {
    const c = byType<ChoiceChallenge>("choice")[0];
    const a = render(<ChallengeCard id={c.id} />);
    c.items.forEach((x, i) => fireEvent.click([...document.querySelectorAll(".seg")[i].querySelectorAll("button")].find((b) => b.textContent === x.answer)!));
    click("Check");
    expect(text()).toContain(`${c.items.length} of ${c.items.length} right.`);
    a.unmount();
    const o = byType<OrderChallenge>("order")[0];
    render(<ChallengeCard id={o.id} />);
    click("Check the order");
    expect(text()).toContain("are in the right place");
    o.steps.forEach((s, want) => {
      const at = () => [...document.querySelectorAll(".order li span")].findIndex((x) => x.textContent?.endsWith(s));
      while (at() > want) fireEvent.click(screen.getByLabelText(`Move up: ${s}`));
    });
    click("Check the order");
    expect(text()).toContain("Correct.");
  });
});

describe("other pages", () => {
  const pages: [string, React.ReactNode][] = [
    ["home", <HomeScreen key="h" map={null} components={92} />],
    ["learn", <LearnScreen key="l" index={pathIndex()} />],
    ["labs", <LabsScreen key="a" />],
    ["projects", <ProjectsScreen key="p" />],
    ["rate limiter", <RateLimiterScreen key="r" />],
    ["internals", <InternalsScreen key="i" atlas={content.atlas} baseline={content.baseline} />],
    ["playground", <PlaygroundScreen key="y" />],
    ["challenges", <ChallengesScreen key="c" />],
    ["progress", <ProgressScreen key="g" />],
    ["about", <AboutScreen key="b" />],
    ["reference", <ReferenceScreen key="f" />],
    ["architecture", <ArchitectureScreen key="t" />],
    ["architecture as text", <ArchitectureTextScreen key="x" />],
    ["architecture sources", <ArchitectureSourcesScreen key="s" />],
    ["architecture, open part", <Explorer key="e" />],
    ...MODULES.filter(isReady).map((m): [string, React.ReactNode] => [`module ${m.n}`, <ModuleScreen key={m.n} slug={m.slug} lessons={pathIndex().filter((e) => e.module === m.n).map((e) => ({ ...e, can: content.lessons.find((l) => l.id === e.id)!.objectives[0]! }))} />]),
    ...LABS.map((l): [string, React.ReactNode] => [`lab ${l.id}`, <LabScreen key={l.id} id={l.id} />]),
  ];
  for (const [name, el] of pages)
    it(`${name} renders and passes the accessibility rules`, async () => {
      history.replaceState(null, "", name === "architecture, open part" ? "/architecture?part=dict" : "/");
      const { container } = render(<Shell>{name === "architecture, open part" ? <div><h1>Map</h1>{el}</div> : el}</Shell>);
      await settle();
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      expect(await audit(container)).toEqual([]);
    }, 30000);
  it("every version of every lab opens from its page", async () => {
    for (const l of LABS) {
      const { unmount } = render(<LabScreen id={l.id} />);
      await settle();
      const n = screen.queryByLabelText("Version of this lab")?.children.length ?? 0;
      const seen = new Set<string>();
      for (let i = 0; i < n; i++) {
        fireEvent.click(screen.getByLabelText("Version of this lab").children[i]);
        await settle();
        seen.add(document.querySelector(".lab-body")?.innerHTML.replace(/_r_\w+_/g, "") ?? "");
      }
      expect(seen.size, l.id).toBe(n);
      unmount();
    }
  });
});

describe("home, theme and search", () => {
  it("shows the bytes of what you type", () => {
    render(<HomeScreen map={null} components={92} />);
    expect(text()).toContain("free");
    click("Run it");
    expect(text()).toContain("Redis answers: OK");
    expect(text()).toContain("user:1 now holds a text or a number. It needs 40 B");
    click("HSET cart apples 3 pears 1");
    expect(text()).toContain("cart now holds a group of named fields");
    fireEvent.change(screen.getByLabelText("Redis command"), { target: { value: " " } });
    click("Run it");
    expect(text()).toContain("Type a command first");
  });
  it("switches between light and dark, and remembers it", async () => {
    render(<Shell>x</Shell>);
    document.documentElement.dataset.theme = "light";
    await act(async () => {});
    const all = () => screen.getAllByRole("switch", { name: "Dark theme" });
    expect(all().every((b) => b.getAttribute("aria-checked") === "false")).toBe(true);
    fireEvent.click(all()[0]!);
    await act(async () => {});
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("lab-theme")).toBe("dark");
    expect(all().every((b) => b.getAttribute("aria-checked") === "true")).toBe(true);
    fireEvent.click(all().at(-1)!);
    expect(localStorage.getItem("lab-theme")).toBe("light");
  });
  it("filters the source map", () => {
    render(<InternalsScreen atlas={content.atlas} baseline="8.12.2" />);
    const all = screen.getAllByRole("row").length;
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "evict" } });
    expect(screen.getAllByRole("row").length).toBeLessThan(all);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzzz" } });
    expect(text()).toContain("No function matches");
  });
});

describe("reference", () => {
  it("finds commands, topics, settings and errors", async () => {
    const { container } = render(<ReferenceScreen />);
    expect(text()).toContain("INCREX");
    click("Sorted sets");
    expect(text()).toContain("ZRANGESTORE");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "evict" } });
    await waitFor(() => expect(text()).toContain("BLESS SET"));
    for (const [tab, want] of [[/^Settings \(\d+\)/, "maxmemory-policy"], [/^Topics \(\d+\)/, "Making room when memory is full"], [/^Errors \(\d+\)/, "OOM"]] as const) {
      click(tab);
      expect(text()).toContain(want);
      expect(await audit(container)).toEqual([]);
    }
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzzz" } });
    await waitFor(() => expect(text()).toContain("Nothing matches here"));
  });
});

describe("rate limiter project", () => {
  it("explains the four ways with an example that is true", () => {
    const run = (a: "fixed" | "log" | "counter" | "bucket", times = EXAMPLE.times) => runLimiter(a, times.map((t) => t * 1000), EXAMPLE.limit, EXAMPLE.windowMs).decisions.map((d) => (d.allowed ? "y" : "n")).join("");
    expect([run("fixed"), run("log"), run("counter"), run("bucket")]).toEqual(["yyyyyy", "yyynnn", "yyynny", "yyynny"]);
    // "The next request is allowed at 12:01:50", and not a second earlier.
    expect(run("log", [50, 55, 58, 109])).toBe("yyyn");
    expect(run("log", [50, 55, 58, 110])).toBe("yyyy");
  });
  it("reacts to every decision", () => {
    render(<RateLimiterScreen />);
    expect(text()).toContain("A rate limiter is a rule that stops somebody from sending too many requests.");
    for (let i = 0; i < 11; i++) click("Send a request");
    expect(text()).toContain("Request 11 is refused with the error 429.");
    click("Start a new window");
    expect(text()).toContain("No requests yet.");
    expect(text()).toContain('"Fixed window" let 20 requests through within 60 seconds.');
    expect(text()).toContain("One more token comes in every 6 seconds. One of these was used as well, so 10 + 1 = 11.");
    click("Sliding log");
    expect(text()).toContain('"Sliding log" let at most 10 through');
    click(/^No, Redis runs/);
    expect(text()).toContain("GET and SET are two commands");
    expect(text()).toContain("isn't safe with more than one server");
    click("One Lua script");
    expect(text()).toContain("ZREMRANGEBYSCORE");
    expect(text()).toContain('EVAL "the script above" 1 rl:{user:42} 10 60000 req-100001');
    click("INCR first, then compare");
    expect(text()).toContain("That is enough only for the fixed window");
    click("Fixed window");
    expect(text()).toContain("INCREX rl:{user:42}:29333333 UBOUND 10 EX 60 ENX");
    click("Token bucket");
    expect(text()).toContain("say in step 1 that a few more are fine");
    expect(text()).toContain("Your design isn't ready yet.");
    click("That is fine");
    click("Refuse all requests");
    expect(text()).toContain("Your design works for the requests that you tried.");
    expect(stateBytes("log", 50)).toBeGreaterThan(stateBytes("counter", 50));
    expect(stateBytes("log", 200)).toBeGreaterThan(stateBytes("log", 50) * 3);
  });
});
