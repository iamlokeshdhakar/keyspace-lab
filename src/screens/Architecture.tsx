import Link from "next/link";
import type { ReactNode } from "react";
import { UpNext } from "@/components/Tiles";
import { Fact, KINDS, KindBadge, CHECKED, LessonLink, places, placeOf, quoteOf, SourceLink } from "@/components/architecture/Fact";
import { More, Settings } from "@/components/architecture/Panel";
import { Stage } from "@/components/architecture/Stage";
import { ArrowLink, LabelRow, PageHead, Title } from "@/components/brand";
import { everyFact, FACTS, FLOWS, GAPS, LINKS, linksOf, partOf, PARTS, VIEWS } from "@/data/architecture/index.ts";
import { isCode, LAYERS, type Kind, type Layer } from "@/data/architecture/types.ts";
import { BASELINE } from "@/engine/redis";

const layers = Object.keys(LAYERS) as Layer[];
const Section = ({ id, left, right, title, light, tone = "", intro, children }: { id: string; left: string; right?: string; title: string; light: string; tone?: string; intro?: ReactNode; children: ReactNode }) => (
  <section className={`band ${tone}`} id={id}>
    <LabelRow left={left} right={right} />
    <div className="intro">
      <h2 className="pair">
        <Title text={title} light={light} />
      </h2>
      {intro && <p>{intro}</p>}
    </div>
    <div className="after">{children}</div>
  </section>
);

export function ArchitectureScreen() {
  const facts = everyFact(), count = (k: Kind) => facts.filter((x) => x.kind === k).length;
  return (
    <div className="arch-page">
      <section className="band arch-top">
        <p className="label">Architecture, Redis {BASELINE}</p>
        <div className="arch-head">
          <h1 className="pair">
            <Title text="Look inside Redis" light="See how the parts work together" accent />
          </h1>
          <p>
            {VIEWS.length} views, {PARTS.length} components and {FLOWS.length} questions. Each statement says where it comes from: the official documentation, or the source code where the documentation is silent.
          </p>
        </div>
      </section>
      <section className="band arch-band" aria-label="The architecture explorer" id="explorer">
        <Stage />
      </section>

      <Section id="kinds" tone="stone" left="How to read it" right="Three kinds of statement" title="What is certain" light="And what is not">
        <dl className="arch-kinds">
          {(Object.keys(KINDS) as Kind[]).map((k) => (
            <div key={k}>
              <dt>
                <KindBadge kind={k} />
              </dt>
              <dd>{KINDS[k].means}</dd>
              <dd className="meta-label">{count(k)} statements</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section id="open" left="Left open" right={`${GAPS.length} topics`} title="Not in the documentation" light="But in the source code" intro={`The official documentation names some of these topics, but doesn't explain how they work today. Each one leads to the component and to the lesson that follow the source code.`}>
        <ul className="arch-gaps">
          {GAPS.map((g) => (
            <li key={g.id}>
              <h3>{g.topic}</h3>
              <p>{g.text}</p>
              <p className="arch-more-line">
                <a href={`/architecture?part=${g.part}`}>{partOf(g.part).name}</a>
                {g.lesson && <LessonLink id={g.lesson} />}
              </p>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="more" tone="stone" left="More ways to read it" title="Without the diagram" light="The same content">
        <div className="facts arch-ways">
          <div>
            <h3>As text</h3>
            <p>All {PARTS.length} components as plain text, for reading, searching and screen readers.</p>
            <ArrowLink href="/architecture/text">Read the text</ArrowLink>
          </div>
          <div>
            <h3>All sources</h3>
            <p>Every page and file behind the statements, with the words that support them.</p>
            <ArrowLink href="/architecture/sources">See the sources</ArrowLink>
          </div>
          <div>
            <h3>Source code map</h3>
            <p>The files of the Redis source code, and what to look for in each of them.</p>
            <ArrowLink href="/internals">Open the map</ArrowLink>
          </div>
        </div>
      </Section>
      <UpNext href="/learn/command-journey" label="Go step by step" title="Follow a command" light="Lesson by lesson" />
    </div>
  );
}

const Back = () => (
  <p>
    <Link href="/architecture">Back to the diagram</Link>
  </p>
);
export function ArchitectureTextScreen() {
  return (
    <div className="wrap page arch-page">
      <PageHead label="Architecture" right={`${PARTS.length} components`} title="Architecture as text">
        The same texts as in the diagram. Open what you need. Each statement says where it comes from.
      </PageHead>
      <Back />
      {layers.map((l) => (
        <section key={l} className="arch-text">
          <h2>{LAYERS[l].name}</h2>
          <p className="small muted">{LAYERS[l].means}.</p>
          {PARTS.filter((p) => p.layer === l).map((p) => (
            <details key={p.id} id={p.id}>
              <summary>
                <b>{p.name}</b>
                <span>{p.line}</span>
              </summary>
              <div className="arch-text-in">
                {FACTS.map(([k, name]) => (
                  <div key={k}>
                    <h3>{name}</h3>
                    {p[k].map((x) => (
                      <Fact key={x.text} fact={x} />
                    ))}
                  </div>
                ))}
                <div>
                  <h3>What it is connected to</h3>
                  <ul>
                    {linksOf(p.id).map(({ link }) => (
                      <li key={`${link.from}>${link.to}`}>
                        {partOf(link.from).name} {link.says} {partOf(link.to).name}.{link.kind === "simplified" && " (Simplified)"}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3>Settings</h3>
                  <Settings part={p} />
                </div>
                <div>
                  <h3>Learn more here</h3>
                  <More part={p} />
                </div>
              </div>
            </details>
          ))}
        </section>
      ))}
      <section className="arch-text">
        <h2>Questions, step by step</h2>
        {FLOWS.map((x) => (
          <details key={x.id}>
            <summary>
              <b>{x.short}</b>
              <span>{x.question}</span>
            </summary>
            <ol className="arch-flow-text">
              {x.steps.map((s) => (
                <li key={s.title}>
                  <h3>{s.title}</h3>
                  {s.facts.map((y) => (
                    <Fact key={y.text} fact={y} />
                  ))}
                </li>
              ))}
            </ol>
          </details>
        ))}
      </section>
      <Back />
    </div>
  );
}

/** Every place in the documentation and in the code, under its page or file. */
function references() {
  const all = [...new Set([...everyFact(), ...LINKS].flatMap((x) => x.src))];
  const group = (srcs: string[]) => {
    const pages = [...new Set(srcs.map((x) => placeOf(x).t))].sort((a, b) => a.localeCompare(b));
    return pages.map((page) => {
      const own = srcs.filter((x) => placeOf(x).t === page);
      return { page, spots: places(own).map((spot) => ({ spot, words: own.filter((x) => placeOf(x).u === placeOf(spot).u).map(quoteOf) })) };
    });
  };
  return { docs: group(all.filter((x) => !isCode(x))), code: group(all.filter(isCode)), quotes: all.length };
}
export function ArchitectureSourcesScreen() {
  const { docs, code, quotes } = references();
  const list = (pages: typeof docs, one: string, many: string) =>
    pages.map((p) => (
      <details key={p.page}>
        <summary>
          <b>{p.page}</b>
          <span>
            {p.spots.length} {p.spots.length === 1 ? one : many}
          </span>
        </summary>
        <ul className="arch-spots">
          {p.spots.map(({ spot, words }) => (
            <li key={spot}>
              <SourceLink src={spot} />
              {words.map((w) => (
                <q key={w}>{w}</q>
              ))}
            </li>
          ))}
        </ul>
      </details>
    ));
  return (
    <div className="wrap page arch-page">
      <PageHead label="Architecture" right={`${quotes} quoted places`} title="Sources of the architecture">
        The architecture section is based on the <a href="https://redis.io/docs/latest/" target="_blank" rel="noreferrer">official Redis documentation</a>, as it was on {CHECKED.date}, and on the <a href="https://github.com/redis/redis/tree/8.12.2" target="_blank" rel="noreferrer">source code of Redis {BASELINE}</a>. The links to the documentation lead to the live pages, which can change.
      </PageHead>
      <Back />
      <section className="arch-text">
        <h2>Official documentation</h2>
        <p className="small muted">
          {docs.length} pages, with the settings file redis.conf.
        </p>
        {list(docs, "section", "sections")}
      </section>
      <section className="arch-text">
        <h2>Source code</h2>
        <p className="small muted">
          {code.length} files. The code belongs to Redis Ltd. and is under the licences named at the top of each file.
        </p>
        {list(code, "place", "places")}
      </section>
    </div>
  );
}
