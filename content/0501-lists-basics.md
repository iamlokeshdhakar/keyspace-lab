---
title: "What a Redis list is, and what you can do with it"
minutes: 12
summary: A list holds many values under one key, in the order in which you added them. You can add and take values at both ends. That makes a list good for a line of jobs, for a stack, or for "the latest ten things". Redis creates a list with the first value and deletes it after the last one.
versions: The replies were tried on a Redis 7.0.15 server. The commands are the same in Redis 8.12.
objectives:
- Add, take and read values at both ends of a list
- Build a queue, a stack and a list of the latest news
- Say when a list is the wrong type
concepts:
- List
- Key
- Value
- Queue
- O(1)
---
## problem: Who is next?

A small doctor's practice has a waiting room. Patients come in, and the one who came first should be called first. The program must remember the names **and** their order.

With one key for each patient, the order gets lost. With one long text, the program would have to read and write everything for each change. You need one value that keeps many things in order.

## concept: A row with two ends

A Redis [[list]] is a row of values under one key. The left end is called the front, or head. The right end is called the back, or tail. You work at the ends:

| Command | What it does |
|---|---|
| `RPUSH queue ana` | Adds `ana` at the back. The R stands for "right" |
| `LPUSH queue ana` | Adds `ana` at the front. The L stands for "left" |
| `LPOP queue` | Takes the value at the front out of the list and gives it to you |
| `RPOP queue` | The same at the back |
| `LLEN queue` | Says how many values there are |

Here is a morning in the practice:

```redis
RPUSH queue ana ben cem
LPOP queue
LLEN queue
```

`RPUSH` answers `(integer) 3`, the new length. `LPOP` answers `"ana"`. Now two names are left, so `LLEN` answers `(integer) 2`.

The same value can be in a list twice. A list doesn't check that. If every value may be there only once, a [[set]] is the better type.

## concept: You don't create a list, and you don't delete it

There is no command for "make a new list". The first `RPUSH` or `LPUSH` creates the key. When you take the last value out, Redis deletes the key by itself. So an empty list and a missing key are the same thing.

- `LPOP` on a missing key answers `(nil)`.
- `LLEN` on a missing key answers 0.
- `LPUSH` on a key that holds a text answers with an error that starts with `WRONGTYPE`.

## example: Read a part of the list

`LRANGE` reads values without taking them out. It needs the first and the last position. Counting starts at 0. A number below 0 counts from the back: -1 is the last value, -2 the one before it.

Say `queue` holds `ana ben cem dia`:

| Command | Answer |
|---|---|
| `LRANGE queue 0 1` | `ana`, `ben` |
| `LRANGE queue -2 -1` | `cem`, `dia` |
| `LRANGE queue 0 -1` | All four |
| `LRANGE queue 9 12` | An empty answer, and no error |

Be careful with `LRANGE queue 0 -1`. In a small list that is fine. In a list with a million values, Redis has to send all of them, and other clients have to wait.

## visual: Work at both ends

:::lab list ends

1. Press "Add at the back (RPUSH)", then "Add at the front (LPUSH)". What happens to the position of `ana`?
2. Press "Take from the front (LPOP)" and then "Take from the back (RPOP)". Which names do you get?
3. Add values at the back until you have five. Type `-2` as the first position and `-1` as the last one. Press "Read this part (LRANGE)".
4. Type `0` and `2`, and press "Keep only this part (LTRIM)". What is left?
5. Take values out until the list is empty.

:::reveal What you should see
1. `ana` was at position 0 and is now at position 1. Everything behind a new first value gets a higher number. The numbers from the back stay the same.
2. First the name that you added at the front, then the one that you added at the back.
3. The last two values. They stay in the list.
4. The first three values. `LTRIM` throws away all others.
5. With the last value, the key is gone too. The next `RPUSH` creates it again.
:::

## application: Three things to build with a list

**A queue: first in, first out.** Add at one end and take from the other. This is the waiting room, or a line of jobs for a program.

```redis
RPUSH jobs j1
LPOP jobs
```

**A stack: last in, first out.** Add and take at the same end. This works like a pile of plates. An example is "undo": the last step is taken back first.

```redis
RPUSH steps s1
RPOP steps
```

**The latest ten.** Add new things at the front, and then keep only the first ten:

```redis
LPUSH news n11
LTRIM news 0 9
```

`LTRIM` keeps the positions 0 to 9 and removes the rest. So the list never gets longer than ten, however much news there is. `LRANGE news 0 9` reads it for the start page. Send the two commands together, between `MULTI` and `EXEC`, and nobody ever sees eleven.

## performance: The ends are quick

Adding and taking at the ends is [[O(1)]]: it takes the same time for ten values and for ten million. Everything in the middle is different. To read position 500,000, Redis first has to go there. The lesson after the next two shows how long that takes.

So here is the simplest rule for lists: **work at the ends.**

You can also add or take several values with one command, for example `RPUSH jobs j1 j2 j3` or `LPOP jobs 3`. That saves trips through the network.

## application: When a list is the wrong type

- **You look for a value by its content.** "Is Ana in the list?" makes Redis look at one value after another. A [[set]] answers this at once.
- **You sort by a number.** For a [[leaderboard]], a [[sorted set]] keeps the order for you.
- **Several groups must read the same entries.** With `LPOP`, an entry is gone after the first reader. A [[stream]] keeps it.
- **You often change values in the middle.** A list can do it, but it isn't made for that.

## check: Check yourself

:::quiz
? You add a, b and c with RPUSH, one after another. What does LPOP answer?
- [x] a
- [ ] c
- [ ] All three
> RPUSH adds at the back, so a is still at the front. LPOP takes from the front.
? What does LRANGE news 0 4 do?
- [ ] It takes the first five values out of the list
- [x] It reads the first five values and changes nothing
- [ ] It reads the values that contain the numbers 0 to 4
> LRANGE only reads. The positions 0, 1, 2, 3 and 4 are five values.
? You take the last value out of a list. What happens to the key?
- [ ] It stays, with an empty list
- [x] Redis deletes it
- [ ] It turns into an empty text
> Redis never keeps an empty list. The next push creates the key again.
:::

## challenge: The latest three

:::challenge latest-three

## next: A list from the inside

You can work with lists now. The next lesson looks inside: how does Redis store a small list, so that it needs almost no extra memory?

## refs
- src: t_list.c pushGenericCommand | LPUSH and RPUSH
- src: t_list.c popGenericCommand | LPOP and RPOP
- src: t_list.c addListRangeReply | The answer of LRANGE
- src: t_list.c ltrimCommand | LTRIM
- doc: https://redis.io/docs/latest/develop/data-types/lists/ | Lists
- doc: https://redis.io/docs/latest/commands/lpush/ | LPUSH
- doc: https://redis.io/docs/latest/commands/lrange/ | LRANGE
- doc: https://redis.io/docs/latest/commands/ltrim/ | LTRIM, with the pattern for the latest entries
