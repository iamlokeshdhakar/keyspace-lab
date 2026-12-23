# Design

Warm paper and warm black, big plain type, hairlines instead of boxes, and one square stop in the accent colour. The values live as CSS variables at the top of `src/app/globals.css`.

## The parts

| Part | Rule |
| --- | --- |
| Colour | Cream `#F2EEE7` or night `#20201F`. The accent is cobalt on light and violet on dark, never both in one section |
| Type | Manrope for headings, DM Sans for text, JetBrains Mono for commands and bytes |
| Headings | Sentence case, ending in a full stop. A page title is a bold line and a light line (`Title`, `PageHead`) |
| The square stop | At most once or twice on a screen |
| Labels | `01 / Name` on the left, a quieter note on the right (`LabelRow`) |
| Lines | A hairline separates things. No card shadows, except one tilted card on the home page |
| Links | `↗` on a link that leads somewhere else (`ArrowLink`). One filled button per view (`Go`, `btn primary`) |
| Words | Plain English that says what it means. `docs/PLAIN-ENGLISH.md` has the rules. No hype, no exclamation marks, no long dashes |
| Explained words | A dotted line. Press it and the meaning appears (`[[word]]` in a lesson, class `word`) |

Home is a landing page: a very large wordmark, one cobalt panel, one stone band, dark bands, a dark ending. A lesson is walked one step at a time, with a bar on top and a dock at the bottom (`src/styles/lesson.css`). Every other page is a tool: a sidebar, a small title, dense but calm.

## The lesson player

The format is shared with the other labs of the family, so that a learner who knows one knows them all.

| Part | Rule |
| --- | --- |
| Step | One idea, a little text, and at most one table, long example, lab or challenge. Step headings are 26 to 36 px, text is 17 px |
| Bar | Logo, all lessons, the place in the lesson, "One page", the sources, the light and dark switch, the menu |
| Dock | Back, the name of the step (it opens the list of steps), Next |
| Lab step | One task at a time above the lab, so that the lab stays in view. A lab is loaded when its step opens |
| Address | Each step has one, for example `/learn/lists-quicklist#a-chain-of-blocks`. The back button of the browser works |
| Focus | A new step puts the focus on its heading. Arrow keys move between steps, except in a field, a button or a lab |
| Without JavaScript | The lesson is one long page |

The light and dark switch (`ThemeSwitch` in `Shell.tsx`) stands at the top of every page: in the header of the home page, in the lesson bar, in the bar on phones and in the sidebar. Until somebody uses it, the site follows the setting of the computer.

The browser keeps three things: `keyspace-lab:v1` (progress, with the last step of each lesson), `lab-theme` and `lab-reading` (`steps` or `page`). The last two names are the same in all labs. A theme chosen under the older name is carried over. `src/site.ts` holds the address of Labshelf, the shared homepage. While it is empty, nothing links to it.

## Colour in diagrams

Each role has a line colour and a fill. Text on a fill is always `--on-fill`.

| Role | Line or word | Fill |
| --- | --- | --- |
| Server, primary | `--server` | `--server-soft` |
| Client, key | `--client` | `--client-soft` |
| Replica | `--replica` | `--replica-soft` |
| Memory, values | `--memory` | `--memory-soft` |
| Network, metadata | `--network` | `--network-soft` |
| Disk, success | `--persist` | `--persist-soft` |
| Failure | `--fail` | `--fail-soft` |
| Selected, active | `--accent` | `--accent` with `--accent-ink` |

Colour never carries a meaning alone. A node that is down says "down" and has a dashed border. A slot block carries its owner's letter.

## Building blocks for labs

Components in `src/components/ui.tsx`: `LabFrame` (always the outer element), `Btn`, `Range`, `Seg` (pills), `Tabs`, `Field`, `Area`, `Pick`, `Stats` (the row of figures), `Notes`, `Log`. In `src/components/views.tsx`: pictures of strings, listpacks, tables, skip lists. `src/lib/usePlay.ts` steps a simulation on a timer, `src/lib/useRedis.ts` gives a lab its own simulated server.

Classes in `globals.css`:

| Class | For |
| --- | --- |
| `row`, `row end`, `spread` | A line of controls that wraps; `end` aligns fields and buttons at the bottom |
| `stack`, `lab-split`, `cols2`, `cols3` | One, two or three columns that collapse on a phone |
| `panel` | A block under a hairline, with an `h4` |
| `node`, `node rep`, `node app`, `node down` | A server, replica, application or dead machine. Contains `header` with a `b`, and a `dl` |
| `store buf`, `store cache`, `store disk`, `store bad` | A place where data sits |
| `chips`, `chip server/mem/ok/bad/rep` | Small values |
| `flow` with `button` or `.step` | Steps of a process |
| `bits`, `bytes`, `lp`, `bucket`, `heap` | Bits, bytes, listpack entries, hash buckets, memory pages |
| `bars` with `bar` (`bar wide`) | A labelled horizontal bar: name, `.t > i`, `.v` |
| `wave`, `tl`, `dots`, `stream` | Charts over time |
| `plot` | An SVG with a `viewBox`; text in it gets the right face |
| `kcard`, `grid-keys` | Keys as cards |
| `wire` | Protocol text or a command and its reply |
| `verdict ok`, `verdict no` | A sentence that says whether it worked |

Rules every lab follows:

1. It has state that the reader changes, and it says in words what changed and why (`Stats`, `Notes`, `Log` or a sentence with `aria-live="polite"`).
2. Every control is a real button, input or select with a label. Nothing depends on hover, drag or colour alone.
3. It works at 340 px wide. A wide picture scrolls inside its own box, which has `tabIndex={0}` and a label.
4. Touch targets are 44 px high.
5. It explains its limits in `limits`. A model is never presented as a measurement.
6. Anything that plays by itself has a pause button and also a step button.
7. A button that can't do anything now is disabled, or a sentence says why nothing happened.
