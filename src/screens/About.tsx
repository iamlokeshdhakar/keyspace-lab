import Link from "next/link";
import { LabelRow, PageHead, Title } from "@/components/brand";
import { CHALLENGES } from "@/data/challenges";
import { LABS } from "@/data/labs";
import { READY_LESSONS } from "@/data/curriculum";
import { PROJECTS } from "@/data/projects";
import { BASELINE } from "@/engine/redis";

export function AboutScreen() {
  return (
    <div className="wrap page about">
      <PageHead label="About" right="Free, no sign-up" title="About this site">
        Keyspace Lab is a free course about Redis, a very fast database that keeps its data in memory.
      </PageHead>
      <section className="section">
        <LabelRow left="01 / What it is" />
        <h2>
          <Title text="What you can do here" />
        </h2>
        <p>
          You can read {READY_LESSONS.length} short lessons, try {LABS.length} labs, solve {CHALLENGES.length} small exercises, look up every Redis command and design {PROJECTS.length} small systems. The course is for everybody who wants to understand Redis: students, developers and people who run it at work. For the first lessons you only need to know a little programming.
        </p>
        <p>
          The name comes from Redis. A <Link href="/glossary">keyspace</Link> is all the data in one Redis database: every key and its value.
        </p>
      </section>
      <section className="section">
        <LabelRow left="02 / Is it real Redis?" />
        <h2>
          <Title text="The Redis on this site is a copy" />
        </h2>
        <p>
          When you type a command here, no real Redis server answers. A small copy of Redis, written for this site, runs in your browser. That is why nothing can break and nothing has to be installed.
        </p>
        <p>
          The copy follows the source code: it stores data in the same forms, changes them at the same sizes, and gives the same error messages. It has the commands that the lessons need, and not all of them.
        </p>
        <p>
          The lessons describe a newer version, Redis {BASELINE}. Your own server can have an older version or other settings. If your work depends on a detail, try it there first.
        </p>
      </section>
      <section className="section">
        <LabelRow left="03 / Sources" />
        <h2>
          <Title text="Where the facts come from" />
        </h2>
        <p>
          The facts come from the <a href="https://redis.io/docs/latest/" target="_blank" rel="noreferrer">official Redis docs</a> and from the <a href="https://github.com/redis/redis/tree/8.12.2" target="_blank" rel="noreferrer">source code of Redis {BASELINE}</a>. At the end of each lesson and project you find links to the pages and lines behind it. If an older version behaves differently, the lesson says so.
        </p>
        <p>The times in the labs are examples that you can change. Where a lesson shows a measured time, it names the version of Redis. Your server can be faster or slower.</p>
      </section>
      <section className="section">
        <LabelRow left="04 / What is simplified" />
        <h2>
          <Title text="What each lab leaves out" />
        </h2>
        <p>A lab shows the important part and leaves out the rest. This list is for people who want to know exactly what is missing.</p>
        <details className="reveal">
          <summary>Show the list of all {LABS.length} labs</summary>
          <div className="scroll" tabIndex={0} role="group" aria-label="Table: what each lab leaves out">
            <table>
              <thead>
                <tr>
                  <th>Lab</th>
                  <th>What is simplified</th>
                </tr>
              </thead>
              <tbody>
                {LABS.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <Link href={`/labs/${l.id}`}>{l.title}</Link>
                    </td>
                    <td>{l.limits}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
      <section className="section">
        <LabelRow left="05 / Projects" />
        <h2>
          <Title text="Use it for something real" />
        </h2>
        <p>
          In {PROJECTS.length} <Link href="/system-design">projects</Link> you design small systems, for example a job queue or a leaderboard. Each one shows what goes wrong with a simple version, and what your choices cost. The course is complete without them.
        </p>
      </section>
      <section className="section" id="your-data">
        <LabelRow left="06 / Your data" />
        <h2>
          <Title text="What the site knows about you" />
        </h2>
        <p>There is no account, and the site sets no cookies. Your progress and your choice of light or dark are saved only in your browser. What you type is not sent to a server.</p>
        <p>
          On the public site, we count visits with Vercel Web Analytics. For each page that is opened, Vercel stores the page, the time and the website you came from. It also stores your rough location, your system, your browser and the kind of device. Vercel says that it doesn&apos;t connect this with a person or an IP address. It can recognize the same visitor for at most 24 hours. You can read more in{" "}
          <a href="https://vercel.com/docs/analytics/privacy-policy" target="_blank" rel="noreferrer">
            Vercel&apos;s page about privacy
          </a>
          .
        </p>
      </section>
    </div>
  );
}
