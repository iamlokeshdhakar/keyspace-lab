# Writing in plain English

Who reads this site: a person who can write a little code, whose first language may not be English, and who has never seen Redis. An expert should also find nothing wrong. `content/01*.md` show the standard.

## Sentences

- Short and literal: about 15 words, at most 25. One idea in each sentence. Subject, verb, object.
- Say who does what: "Redis deletes the key", not "the key is dropped" and not "It goes".
- No idioms, no word play, no poetry: not "pull the plug", "on the wire", "the bill comes later", "earns its place", "for free", "walks the keyspace". Everyday words: "use", "start", "need", "keep".
- Every "it", "this" and "that" must point to a word in the same or the previous sentence.
- No sentences without a verb. No three facts packed into one line.
- "You" for the reader. Contractions are fine. British spelling. No exclamation marks, no emoji, no long dashes (use a full stop, a comma or a colon).
- Say what is good and what is bad when you give a number: "p99 is 40 ms. That is slow: a normal answer takes less than 1 ms."

## Words

- Explain a technical word when it first appears in a lesson: in half a sentence, or with `[[word]]`, which lets the reader press the word and see its meaning. `[[shown words|Term]]` shows other words. The term must be in `content/glossary/*.md`. Use `[[...]]` only at the first use in a lesson, never in headings, tables, code or link text.
- The front matter `concepts:` lists 3 to 8 words the reader needs first. Each must be a glossary term. The page shows their meanings at the top.
- Spell out abbreviations once: "TTL (time to live)", "AOF (append-only file)".
- Explain a command before the reader has to use it: what it does, and what each part means. If a task needs a command or an option, the lesson must show an example of it first, with other values.

## Shape of a lesson

1. `summary:` two to four plain sentences that say the point. A reader who reads only this has learned something true.
2. `problem`: a concrete situation. Who has the problem, and what goes wrong?
3. `concept`: the idea in plain words, with an everyday comparison if it helps. A comparison must not teach anything false about Redis. If it stops being true at some point, say so.
4. `example`: a small worked example with real commands and their replies, or a calculation with numbers. Every hard idea and every formula gets one. A challenge that asks for a calculation needs a solved example with other numbers before it.
5. The lab, with numbered steps that use the exact names of the buttons, then `:::reveal What you should see` with the answers.
6. `application`, `performance`: what to do in a real system. Settings with their names and what they mean.
7. `internals`: function names and C code live here, after the plain explanation, never before. In modules 1 to 3 the reader may skip this section, so the quiz must not need it.
8. `check`: questions that the lesson has answered. Wrong options must be clearly wrong after reading. The explanation says why in simple words.
9. `next`: two sentences. What was learned, and what the next lesson that is ready is about. Look at the order of the files in `content/`: the Next button goes there. Don't promise a lesson that isn't there.

Headings say what is in the section: "How Redis finds a key", not "Walk it". Sentence case, no full stop. A question is fine.

Version details that a beginner doesn't need go to `versions:` or to the end of a section, not into the middle of an explanation.

## Facts

Keep every fact correct. If you change the wording of a fact, check it again in the source code or in the docs. Don't make a number rounder than it is without "about". When something is true only with default settings, say so. "Usually" and "about" are honest words. "Always" and "never" need proof.

## Labs

- `goal` says what the lab shows, in one sentence that starts with a verb: "Shows how two servers can delete each other's changes."
- `start` says what to press first and what to look at.
- `limits` says what is simplified, in plain words.
- A button says what it does: "Crash the server", not "Pull the plug". If a Redis word matters, add it: "Save a snapshot (BGSAVE)".
- A label of a number says what is counted, and a bad result is marked as bad and says why.
- An empty or wrong input gets one short sentence that says what to type.
- The names in the lab and in the lesson are the same.
