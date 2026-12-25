import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { plain, Visits } from "@/components/Visits";

vi.mock("next/navigation.js", () => ({ useParams: () => ({}), usePathname: () => "/labs", useSearchParams: () => new URLSearchParams() }));
const scripts = () => [...document.head.querySelectorAll("script")].map((s) => s.getAttribute("src"));

describe("counting visits", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    document.head.innerHTML = "";
  });
  it("loads nothing on your own computer", () => {
    render(<Visits />);
    expect(scripts()).toEqual([]);
  });
  it("loads one script from the site's own address when the site is public", () => {
    vi.stubGlobal("location", { hostname: "keyspace.example" });
    render(<Visits />);
    expect(scripts()).toEqual(["/_vercel/insights/script.js"]);
  });
  it("sends the page, and nothing after ? or #", () => {
    expect(plain({ type: "pageview", url: "https://keyspace.example/labs/search?q=ana#top" })).toEqual({ type: "pageview", url: "https://keyspace.example/labs/search" });
  });
  it("is added only to a build on Vercel, and there are no custom events", () => {
    const layout = readFileSync("src/app/layout.tsx", "utf8");
    expect(layout).toContain("{onVercel && <Visits />}");
    expect(readFileSync("src/components/Visits.tsx", "utf8")).not.toMatch(/\btrack\b/);
  });
});
