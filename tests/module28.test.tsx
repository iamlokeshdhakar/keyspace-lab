/** Module 28: search and retrieval, step by step as in the lessons. */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SearchLab } from "@/labs/programming/search";
import { buildIndex, DOCS, explain, judge, knn, l2, nearMiss, parseQuery, PROMPTS, QueryError, rrf, search } from "@/sims/search";
import { entries, find, garbage, indexReducer, initIndex, NEW, OTHER, percentIndexed, type IndexAction } from "@/sims/searchindex";

const click = (name: string | RegExp, n = 1) => {
  for (let i = 0; i < n; i++) fireEvent.click(screen.getAllByRole("button", { name })[0]);
};
const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label, { selector: "input,select" }), { target: { value } });
const slide = (label: string, v: number) => fireEvent.change(screen.getByRole("slider", { name: new RegExp(`^${label.replace(/[()]/g, "\\$&")}`) }), { target: { value: String(v) } });
const stat = (label: string) => screen.getAllByText(label).map((x) => x.parentElement?.querySelector("b")?.textContent).find(Boolean);
const text = () => (document.body.textContent ?? "").replace(/\s+/g, " ");
const ix = buildIndex();
const ids = (q: string) => search(ix, q).hits.map((h) => DOCS[h.doc].id);

describe("the index", () => {
  const go = (...as: IndexAction[]) => as.reduce(indexReducer, initIndex());
  it("reads old keys later and new ones at once", () => {
    const s = go({ type: "create" }, { type: "set", product: NEW });
    expect(find(s, "wireless")).toEqual(["p:4"]);
    expect(s.waiting).toEqual(["p:1", "p:2", "p:3"]);
    expect(percentIndexed(s)).toBe(0.25);
  });
  it("leaves out stop words, other prefixes and keys that were deleted before the scan", () => {
    const s = go({ type: "create" }, { type: "scan" }, { type: "scan" }, { type: "scan" }, { type: "set", product: OTHER });
    expect(Object.keys(s.lists)).not.toContain("the");
    expect(s.lists.fan).toBeUndefined();
    expect(go({ type: "create" }, { type: "del", key: "p:1" }).waiting).toEqual(["p:2", "p:3"]);
  });
  it("gives a new number for every change, and never shows old entries", () => {
    let s = go({ type: "create" }, { type: "set", product: NEW });
    for (let i = 0; i < 5; i++) s = indexReducer(s, { type: "set", product: NEW });
    expect(s.next).toBe(7);
    expect(find(s, "mouse")).toEqual(["p:4"]);
    expect(garbage(s)).toBe(15);
    s = indexReducer(s, { type: "gc" });
    expect([garbage(s), entries(s), s.table.length]).toEqual([0, 3, 1]);
  });
});

describe("the query language", () => {
  it("finds what the lesson says", () => {
    expect(ids("keyboard mouse")).toEqual([]);
    expect(ids("keyboard|mouse").sort()).toEqual(["p:5", "p:6"]);
    expect(ids("wireless -speaker").sort()).toEqual(["p:1", "p:5", "p:8"]);
    expect(ids("-wireless speaker")).toEqual(["p:9"]);
    expect(ids('"cancelling noise"')).toEqual([]);
    expect(ids("cancelling noise")).toEqual(["p:1"]);
    expect(ids("@price:[49 (59]")).toEqual(["p:5"]);
    expect(ids("@price:[49 59]")).toEqual(["p:3", "p:5"]);
    expect(ids("(headphones|earbuds) @price:[50 100]").sort()).toEqual(["p:2", "p:8"]);
  });
  it("counts the averages of the FT.AGGREGATE example", () => {
    const hits = ids("keyboard|microphone").map((id) => DOCS.find((d) => d.id === id)!);
    const avg = (c: string) => hits.filter((d) => d.category === c).reduce((n, d, _, a) => n + d.price / a.length, 0);
    expect([avg("audio"), avg("office"), new Set(hits.map((d) => d.category)).size]).toEqual([199, 84, 2]);
  });
  it("gives more for a rare word, and refuses what it can't read", () => {
    const parts = search(ix, "wireless|keyboard").hits[0].parts;
    expect(parts.find((p) => p.term === "keyboard")!.idf).toBeGreaterThan(parts.find((p) => p.term === "wireless")!.idf);
    for (const q of ["@price:[50]", "@colour:{red}", "k*", "(wireless", "the for"]) expect(() => parseQuery(q)).toThrow(QueryError);
    expect(nearMiss(ix, parseQuery("speakers"))).toEqual(["speakers", "speaker"]);
    expect(explain(parseQuery("quiet the office"))).toBe("INTERSECT {\n  quiet\n  office\n}");
  });
});

describe("near and joined", () => {
  it("measures the squared distance, and joins by place", () => {
    expect(l2([0, 0], [3, 4])).toBe(25);
    const [a, b] = rrf([[7, 3], [3, 9]]);
    expect(a).toMatchObject({ doc: 3, ranks: [2, 1] });
    expect(a.score).toBeCloseTo(0.0325, 4);
    expect(b.score).toBeCloseTo(1 / 61, 10);
  });
  it("finds the same with both good ways of filtering, for many questions", () => {
    for (let x = 0; x <= 10; x++)
      for (let y = 0; y <= 10; y++)
        for (const max of [40, 60, 120, 250])
          for (const k of [1, 3, 5]) {
            const pass = (d: (typeof DOCS)[number]) => d.price <= max;
            const f = (m: "adhoc" | "batches") => knn(DOCS, [x / 10, y / 10], k, pass, m).found;
            expect(f("batches")).toEqual(f("adhoc"));
          }
  });
  it("never lets a limit keep customers apart", () => {
    const p = PROMPTS.find((x) => x.otherTenant)!;
    expect([judge(p, 1, false, false), judge(p, 1, true, false)]).toEqual(["false", "miss"]);
  });
});

describe("lesson: an index over your hashes", () => {
  it("does what the steps say", () => {
    render(<SearchLab />);
    click("FT.CREATE");
    expect(text()).toContain("FT.SEARCH idx wireless: nothing");
    click("HSET p:4 (new)");
    expect(text()).toContain("FT.SEARCH idx wireless: p:4");
    click("Scan one old key", 3);
    expect(stat("percent_indexed")).toBe("1.00");
    expect(text()).toContain("FT.SEARCH idx wireless: p:4, p:1, p:2");
    click("HSET p:2 (change)");
    expect(text()).toContain("number 3 is marked as deleted, and the product gets number 5");
    expect(stat("Entries of deleted documents")).toBe("3");
    click("DEL p:1");
    expect(stat("Entries of deleted documents")).toBe("6");
    click("Clean up");
    expect(text()).toContain("The cleaner removed 6 old entries");
    const before = stat("Entries in all lists");
    click("HSET user:1");
    expect(stat("Entries in all lists")).toBe(before);
    expect(text()).toContain("the index ignores it");
  });
});

describe("lesson: querying and scoring", () => {
  it("does what the steps say", () => {
    render(<SearchLab variant="text" />);
    expect([stat("Entries in these lists"), stat("Lists that Redis reads"), stat("Products found")]).toEqual(["8", "2", "2"]);
    set("Query", "wireless");
    expect(document.querySelector("ol.log li")!.textContent).toContain("5. wireless keyboard");
    click("speaker|microphone");
    expect(document.querySelector("ol.log li")!.textContent).toMatch(/4\. party speaker.*speaker .* \+ microphone/);
    set("Query", "noise cancelling");
    expect(screen.getByLabelText("Plan of the query").textContent).toContain("INTERSECT");
    click('"noise cancelling"');
    expect(screen.getByLabelText("Plan of the query").textContent).toContain("EXACT");
    click("@category:{sport} @category:{home}");
    expect(stat("Products found")).toBe("1");
    set("Query", "@category:{sport|home}");
    expect(stat("Products found")).toBe("3");
    set("Query", "the");
    expect(text()).toContain("leaves out stop words");
    set("Query", "speakers");
    expect(text()).toContain("stores the stem of each word");
  });
});

describe("lesson: vector and hybrid search", () => {
  it("shows where the filter works", () => {
    render(<SearchLab variant="vector" />);
    const list = () => document.querySelector("ol.log")!.textContent;
    expect(list()).toMatch(/wired headphones for the studio.*noise cancelling.*wireless keyboard/);
    slide("Price up to", 60);
    expect([stat("Found"), stat("Distances calculated")]).toEqual(["3", "4"]);
    expect(list()).toMatch(/wireless keyboard.*noise machine.*portable wireless speaker/);
    click("Filter in your program");
    expect(stat("Found")).toBe("1");
    expect(text()).toContain("2 products are missing");
    click("Nearest first, in batches");
    expect([stat("Found"), stat("Batches"), stat("Distances calculated")]).toEqual(["3", "3", "10"]);
  });
  it("joins two lists", () => {
    render(<SearchLab variant="hybrid" />);
    const rows = () => [...document.querySelectorAll("tbody tr")].map((r) => r.textContent);
    expect(rows()[0]).toBe("1keyboard1/(60+1)1/(60+4)0.0320");
    expect(rows()[1]).toBe("2studio headphonesnot in the list1/(60+1)0.0164");
    set("Words", "headphones");
    set("Meaning of the question", "against noise");
    expect(rows()[0]).toBe("1headphones1/(60+2)1/(60+1)0.0325");
    expect(rows()).toContainEqual(expect.stringMatching(/noise machine.*0\.0161/));
    set("Words", "headset");
    expect([stat("Found by words"), stat("In the new list")]).toEqual(["0", "4"]);
  });
});

describe("lesson: semantic caching", () => {
  it("does what the steps say", () => {
    render(<SearchLab variant="semantic" />);
    const now = () => [stat("Right answers from the cache"), stat("Wrong answers from the cache"), stat("Cost with the cache, in model calls")];
    expect(now()).toEqual(["6", "4", "82"]);
    slide("Similarity needed", 0.92);
    expect(now()).toEqual(["3", "1", "28"]);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(now()).toEqual(["3", "0", "9"]);
    click("Change the price of Pro");
    expect(stat("Wrong answers from the cache")).toBe("1");
  });
  it("calculates the examples of the lesson and the challenge", () => {
    const cost = (all: number, right: number, wrong: number, harm: number) => all - right - wrong + wrong * harm;
    expect([cost(1000, 400, 30, 20), cost(1000, 250, 4, 20), 2000 - cost(2000, 500, 12, 25)]).toEqual([1170, 826, 212]);
    expect(cost(2000, 491, 21, 25)).toBeGreaterThan(2000);
  });
});
