# Audit of 22 December 2026

The question was: can everybody use and understand this site, also with simple English and no Redis knowledge?

## How it was done

1. Three test readers read the text of every lesson and page as a beginner with B1 English. The readers were AI helpers who got only the page text. They wrote down each sentence they could not follow.
2. A fourth helper pressed every button and typed odd input into every field with an automatic test: nothing, letters, very long texts, emoji.
3. All pages were rewritten. The rules are in `docs/PLAIN-ENGLISH.md`.
4. Three new readers read the new text. Two others checked the facts again, against the source code of Redis 8.12.2, the official docs and a running server.
5. What they found was fixed. `tests/audit.test.tsx` keeps the most important points from coming back.

## The site as a whole

| What was wrong | What changed |
|---|---|
| The first screen did not say what the site is, who it is for or that it is free | It now says: "Learn Redis by trying it. Free, in your browser." Below it, four sentences say what Redis is, what the course does and what you need to know |
| Nothing explained Redis itself | A short section compares it to a shared notebook and gives three examples |
| The first result a visitor saw was "stored as embstr in 40 B" | Each example command says what it means. The memory picture is behind "See how Redis keeps it in memory" |
| Headings were small poems: "Start anywhere. It connects." | Headings say what is in the section |
| Menu names were unclear: "System design", "Redis internals", "Reference" | "Projects", "Source code map", "Look up a command". New: "Word list" and "About this site" |
| "13 projects", but one was ready. More than 60 lines said "planned" | "1 ready, 12 planned". Topics without lessons stand in one line, "Not ready yet" |
| Technical words were used and never explained | A word list with more than 200 words. Every lesson lists the words it needs, and words with a dotted line show their meaning when you press them |
| The About page did not say what the site is | It starts with that. Then it says what was checked and what was not |
| Labs did not say what they are for or what to press | Every lab says what it shows and where to start |
| Tasks in the labs had no answers | "What you should see" under the steps |
| Starting the site needed knowledge of npm | A file to double-click on Windows, one line on macOS and Linux, a list of common problems |

## Before and after

| Before | After |
|---|---|
| The work was not in the idea. It was in the translation. | Every page view meant several slow steps: add a row, find the oldest row and delete it, and write it all to the disk. |
| From nothing on that machine to everything since the last snapshot, as you configure it | A table with four settings, and what is left after a power cut at 12:00 for each |
| A design shows its character on a bad day. | Here the same requests run again. After half of them, one server stops. |
| Nothing ticks. | Redis saves the moment when the key ends. |
| It walks the entire keyspace on the main thread while everyone waits. | Redis has to look at every key, and all other clients wait. |
| no: when the kernel feels like it | `no`: never. Linux decides when it writes to the disk. |
| The child walks the dataset and writes it to a file. | It only does one job: it writes the data to a file. |

## Mistakes in the program that were fixed

| Problem | Seen as |
|---|---|
| Two open tabs deleted each other's progress | High |
| An emoji inside quotes was saved with the wrong bytes | High |
| Damaged saved progress stopped every page, and there was no error page | Medium |
| Typing `constructor` stopped the message inspector | Medium |
| Bars on the progress page had no width on phones. The expiry chart was cut off | Medium |
| The phone menu: Escape did nothing, the focus got lost, a press outside did not close it | Medium |
| The focus ring on "Copy" could not be seen in the light theme | Medium |
| "Reset" kept old settings in 17 lab versions | Medium |
| Answer cards accepted "80000 MB" for 80,000 bytes | Medium |
| Several buttons did nothing and did not say why | Medium |
| **Made by this audit:** the terminal and the new explained words shared one class name, `.term`. The terminal lost its dark box, its typeface and its height, and buttons covered the input. It was seen when the site was opened in a browser. The explained words now use `.word`, and a test fails if one class name is used for two things | High |
| Empty score counted as 0, Tab deleted typed text, "Days in a row: 1" after removing the progress, search found nothing for two words, `KEYS` with many stars could freeze the page, hints were not announced, weak colours in some pictures, small keys on phones | Low |

Some labs also behaved differently from Redis or from their lesson. "Share the slots equally" moved half of the slots instead of a quarter. An intset got smaller again after a big number was deleted. The simulated `KEYS` deleted expired keys. A replica that lost its connection during a full sync could continue as if nothing had happened. These are fixed.

## Facts that were corrected

- `DEL` on a big list is quick, because a list is made of few blocks. Big sets, hashes and sorted sets are slow to delete.
- The rules for snapshots count changes, not changed keys. The changes are counted from the beginning of the last save.
- `SINTER` needs at most "smallest set × number of other sets" checks.
- A server that follows a new primary also gets a second replication ID.
- Before Redis 8.2, the name of a key was in a block of its own. There was no second copy.
- One small session needs about 110 bytes, not 100.
- After a restart from a snapshot, small sets and sorted sets can go back to the small form.

## What is still open

- **Real people.** The test readers were AI helpers. Two or three real beginners would show more.
- **Safari, Firefox and screen readers** were not tested.
- **The start file for Windows** was written with care, but it was not run on Windows.
- **The steps to install Redis** follow the official docs of 21 December 2026. They were not carried out.
- **Long lessons.** The lessons are about twice as long as before, because of the examples and answers. The longest is "Install and start Redis". Readers suggested to split "MOVED and ASK" (the part about a stopped server) and to shorten "How a replica keeps up with its primary". That can happen when these modules get their own round.
- **Deep sections.** The part "Inside Redis" of each lesson is still for people who want to read code. It is marked as extra detail.
- **`BLESS`, `INCREX` and a few other new commands** are explained but don't work in the simulated terminal. The lessons say so.
- **Very large values** can make the terminal slow. The printed answer is cut, but the whole value is still kept.
