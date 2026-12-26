import Link from "next/link";
import type { ReactNode } from "react";
import { DOCS, PROJECTS, projectPath } from "@/data/projects";
import { labById } from "@/data/labs";
import { lessonById } from "@/lib/content";
import { plain } from "@/lib/path";
import { LabelRow, Title } from "./brand";
import { Facts } from "./Facts";

/** A practice project: its screen, and below it what the page leaves out, what to read, and the next project. */
export function ProjectPage({ id, children }: { id: string; children: ReactNode }) {
  const at = PROJECTS.findIndex((p) => p.id === id);
  const p = PROJECTS[at];
  const next = PROJECTS[at + 1];
  return (
    <>
      <Facts path={projectPath(id)} />
      {children}
      <div className="wrap project project-end">
        <section className="stage" aria-label="Read more">
          <LabelRow left="Read more" />
          <h2>
            <Title text="Where this comes from" />
          </h2>
          <p>
            <strong>What is simplified here:</strong> {p.limits}
          </p>
          <div className="project-more">
            <div>
              <h3>Lessons</h3>
              <ul>
                {p.lessons.map((x) => (
                  <li key={x}>
                    <Link href={`/learn/${x}`}>{plain(lessonById(x)!.title)}</Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3>Labs</h3>
              <ul>
                {p.labs.map((x) => (
                  <li key={x}>
                    <Link href={`/labs/${x}`}>{labById(x)!.title}</Link>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3>Redis docs</h3>
              <ul>
                {p.docs.map(([title, to]) => (
                  <li key={to}>
                    <a href={DOCS + to} target="_blank" rel="noreferrer">
                      {title} <span aria-hidden>↗</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <p className="project-next">
            {next ? (
              <>
                Next project: <Link href={projectPath(next.id)}>{next.title}</Link>
              </>
            ) : (
              <>
                This was the last project. <Link href="/system-design">See all projects</Link>
              </>
            )}
          </p>
        </section>
      </div>
    </>
  );
}
