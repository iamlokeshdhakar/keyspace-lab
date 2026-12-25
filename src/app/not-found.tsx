import type { Metadata } from "next";
import Link from "next/link";
import { Go, PageHead } from "@/components/brand";

export const metadata: Metadata = { title: "Page not found", description: "There is no page at this address. The lessons, the labs and the list of commands are one step away.", robots: { index: false } };

const PLACES = [
  ["/labs", "The labs", "small experiments in your browser"],
  ["/reference", "Look up a command", "all commands of Redis, with a search"],
  ["/glossary", "The word list", "technical words in plain English"],
  ["/architecture", "The architecture", "how the parts of Redis work together"],
] as const;

export default function NotFound() {
  return (
    <div className="wrap page">
      <PageHead label="404" right="Page not found" title="Nothing here" light="Redis would answer (nil)">
        There is no page at this address. The address may be wrong, or the page may have moved. If you were looking for a lesson, the path has all of them and a search.
      </PageHead>
      <Go href="/learn">Open the lessons</Go>
      <section className="section">
        <h2>Or try one of these.</h2>
        <ul>
          {PLACES.map(([href, name, what]) => (
            <li key={href}>
              <Link href={href}>{name}</Link>: {what}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
