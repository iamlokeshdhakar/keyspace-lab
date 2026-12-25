import { MODULES } from "@/data/curriculum";
import { BASELINE } from "@/engine/redis";
import { SITE } from "@/site";
import { origin } from "./origin";
import { allPages, type PageInfo } from "./pages";

/** The text of llms.txt (see https://llmstxt.org): what the site is, and its pages with one line on each. */
export function llms(): string {
  const at = origin();
  const pages = allPages().filter((p) => !p.hidden);
  const line = (p: PageInfo) => `- [${p.title}](${at}${p.path}): ${p.description}`;
  const of = (kind: PageInfo["kind"], module?: number) => pages.filter((p) => p.kind === kind && (module === undefined || p.module === module)).map(line).join("\n");
  return `# ${SITE.name}

> ${pages.find((p) => p.kind === "home")!.description}

The course is for everybody who wants to understand Redis: students, developers and people who run it at work. It is an independent project, not made by Redis Ltd.

- The facts are about Redis Open Source ${BASELINE}. Other versions can differ, and a lesson says so where it matters.
- Every lesson ends with links to the official docs and to the lines of the source code behind it.
- The Redis in the labs is a small copy that runs in the browser. It is not a real server, and its times are examples, not measurements.

## Start here

${of("page")}

${MODULES.map((m) => `## Module ${m.n}: ${m.title}\n\n${of("module", m.n)}\n${of("lesson", m.n)}`).join("\n\n")}

## Labs

${of("lab")}
`;
}
