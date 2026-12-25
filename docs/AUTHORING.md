# Writing a lesson

Read `docs/PLAIN-ENGLISH.md` first. It has the rules for words, sentences and examples. The tests check some of them.

1. Add the lesson to its module in `src/data/curriculum.ts` as `["my-lesson", "Title"]`.
2. Create `content/MMLL-my-lesson.md`. The number (module, lesson) sorts the files and the rest is the address.
3. Run `npm run content`, or `npm run dev`, which runs it first.

```markdown
---
title: Title, exactly as in curriculum.ts
minutes: 8
summary: Three or four short sentences. They appear at the top as "In short".
objectives:
- What the reader can do afterwards
concepts:
- A word from the word list, spelled the same way
versions: Optional. One sentence on what differs between releases.
---

## problem: Why this matters

Paragraphs, lists, tables and fenced code. Inline: `code`, **bold**, *emphasis*, [links](/learn/other-lesson).
A word that readers can press: [[hash table]], or [[tables|hash table]] when the sentence needs another form.

## example: A small example

One case from everyday life or from a real app, with real numbers.

:::lab string sds

:::reveal What you should see
The answer to the steps above. It stays closed until the reader opens it.
:::

:::note trap
One paragraph.
:::

## check: Check yourself

:::quiz
? The question
- [ ] A wrong option
- [x] The right one
> Why, in a sentence or two.
:::

## challenge: Name of the challenge

:::challenge challenge-id

## refs

- src: t_string.c setGenericCommand | What to look for there
- doc: https://redis.io/docs/latest/commands/set/ | SET
```

Section kinds: `problem`, `concept`, `example`, `visual`, `internals`, `experiment`, `application`, `performance`, `check`, `challenge`, `next`. Use the ones the topic needs. Every lesson has `problem`, `check` and `refs`, and at least one link to the official documentation.

A `src:` symbol must be in `scripts/source-index.json`. To add one, run `scripts/index-source.mjs` on a checkout of the baseline. While writing, `scripts/check-lesson.mjs` checks symbols and docs links against local checkouts.

Note tones: `trap`, `example`, `compare` and `skip` (extra detail that a beginner can skip).

## Adding a word to the word list

The words are in `content/glossary/*.md`. Each has a name, one or two plain sentences, and an example where it helps. `npm run content` checks that every `[[word]]` and every entry under `concepts:` exists.

## How a lesson becomes steps

You write sections and blocks. `src/lib/steps.ts` cuts them into steps. No text is lost. A few things help:

- Give a section one idea. A long section becomes "Part 1 of 2".
- A lab gets a step of its own. The short paragraph before it and the numbered list after it come along. The list is shown one task at a time.
- A section that talks about a lab needs its own `:::lab` line, because the lab of an earlier step isn't in view.
- Don't write "above" or "below". Name the thing: "the table with three servers".
- `src/data/check-places.json` says after which section each question is asked. Count the sections from 0. Without an entry, the question comes at the end.
- The title of a section makes the address of its step. A new title breaks old links to that step, but never the progress of a reader.

## Adding a lab

1. Put the model in `src/engine` or `src/sims` as plain functions, and test it.
2. Write the component in `src/labs/<area>/`, inside `LabFrame`. `docs/DESIGN.md` lists the building blocks.
3. Describe it in `src/data/labs/<area>.ts`, limits and versions included. `goal` says what the lab shows and `start` says what to press first. Then register it in `src/labs/<area>/index.tsx`.
4. Add a test that uses the controls.

A title for search engines goes into `LAB_TITLES` in `src/data/titles.ts`. A lesson needs one there only if its heading doesn't say "Redis" or is longer than 52 letters.

## Adding a challenge

`src/data/challenges/<area>.ts` has four types: `terminal` (goals check the state left behind), `answer`, `choice` and `order`. The tests replay each terminal solution and check that an empty attempt fails.

## Adding a source walkthrough

`content/walkthroughs/<id>.json` holds a short excerpt and its steps. A lesson shows it with `:::lab source <id>`. Add the id to `src/data/walkthroughs.ts` and to the variants of the lab `source`. Then run `node scripts/check-walkthroughs.mjs /path/to/redis`. It compares every line with a checkout of Redis, so that no line is wrong or out of date.

## The architecture section

Each component stands in `src/data/architecture/parts/`, each connection in `links.ts`, the pictures in `views.ts` and the questions in `flows.ts`.

- `f("Statement.", "page: words from the page")` is documented. `f("Statement.", "file.c function: words from a comment")` comes from the source code. `own("Statement.")` is simplified.
- Quote the words that prove the statement, not the title of the page. Write the statement in your own simple words.
- A component needs all sections, at least one connection, one lesson and a place in one view.
- Run `npm run verify:architecture -- --write` with `REDIS_DOCS` and `REDIS_SRC`. It finds the section or the line for each quote and writes `sources.generated.json`. Then run `npm test`.
