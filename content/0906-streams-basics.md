---
title: "Streams: a log that everybody can read"
minutes: 11
summary: A stream is a list of events. New events are added at the end, and each one gets an ID with the time. Reading removes nothing. So several programs can read the same events, and each one remembers how far it has come.
objectives:
- Add events with XADD and read them with XRANGE
- Explain the two parts of an ID
- Read only what is new with XREAD
concepts:
- Stream
- Entry ID
- Field
- Timestamp
- Blocking command
---
## problem: Three programs, one door

A door sends a message each time somebody goes in or out. Three programs need these messages. One shows a list of visitors, one raises an alarm at night, and one keeps a history.

With a [list](/learn/lists-basics), the first program that takes a message removes it. The other two never see it. What you need is a log book: everybody can read it, and nobody tears out pages.

## concept: A log book with numbered lines

A Redis [[stream]] is such a book. You can only add new lines at the end. Each line is called an entry. An entry has [[fields|field]] and values, like a small hash.

Each entry gets an [[ID|entry id]] with two parts:

```text
1760000000000-0
time in ms    number
```

The first part is the time in milliseconds. The second part counts entries that arrive in the same millisecond.

An ID is always larger than the one before. So it is like a bookmark: a program remembers the last ID it has read, and later asks for everything after it.

## example: Write and read

```redis
XADD door 1000-0 who ana dir in
XADD door 2000-0 who bo dir in
XADD door 2000-1 who ana dir out
XRANGE door - + COUNT 1
```

1. `XADD` adds an entry to the stream `door`. After the key comes the ID, and then the fields and values. The answer is the ID.
2. In a real program, write `*` in place of the ID. Then Redis takes the time of its own clock. Here we use small IDs that are easy to read.
3. `XRANGE` reads a part of the stream. `-` means the very first ID, and `+` the very last one. `COUNT 1` asks for one entry only.

The answer is the ID and the fields of the first entry:

```text
1) 1) "1000-0"
   2) 1) "who"
      2) "ana"
      3) "dir"
      4) "in"
```

`XREVRANGE door + - COUNT 1` reads the newest entry. `XLEN door` counts the entries.

## example: Only what is new

A program has read everything up to `1000-0`. Now it asks for the rest:

```redis
XREAD COUNT 10 STREAMS door 1000-0
```

The answer has the entries `2000-0` and `2000-1`. The entry `1000-0` itself isn't in it, because `XREAD` means "after this ID".

If there is nothing new, the answer is empty. A program can also wait: `XREAD BLOCK 5000 STREAMS door $` waits up to 5,000 ms for the next entry. The `$` means "after the newest one there is now".

## experiment: Your own log book

:::lab terminal stream

1. Type `XADD door * who ana dir in`, and then the same for `bo`. Look at the two IDs.
2. Type `XLEN door`, and then `XRANGE door - +`. Are both entries there?
3. Type `XADD door 5-0 who chen dir in`. Why does Redis refuse it?
4. Copy the ID of the first entry. Type `XREAD STREAMS door` and then this ID. What do you get?

:::reveal What you should see
1. The first part is the time of the lab's clock. The second ID is larger than the first.
2. `2`, and both entries with their fields. Reading removed nothing.
3. The ID `5-0` is smaller than the last one. IDs can only go up.
4. Only the entry of `bo`, because it is the only one after this ID.
:::

## application: Stream, list or Pub/Sub?

| You need | Good choice |
|---|---|
| Several programs read the same events | Stream |
| Somebody wants to read old events again | Stream |
| Each job is done once, by one worker | List, or a stream with a consumer group |
| Only those who listen right now get it | Pub/Sub |

A consumer group shares the entries of a stream among several workers. It also remembers which entries are not finished yet. [Groups have a lesson of their own](/learn/streams-groups).

A stream grows with every entry. Tell Redis to keep only the newest ones:

```redis
XADD door MAXLEN ~ 1000 * who cy dir in
```

This adds an entry and keeps about the newest 1,000. The next lesson explains the `~`.

## performance: Small and quick

On our test server, `XADD` with two fields took about 4 µs. `XRANGE` with ten entries took 8 µs.

A stream with 200,000 entries needed 3.4 MB, so about 17 bytes for each entry. That is very little for two field names, two values and an ID. The next lesson shows why.

## internals: IDs that never go back

This part is for people who like to read code. You don't need it for the questions.

- `streamNextID()` makes the next ID. If the clock of the server was set back, it keeps the old time and only counts up the second part.
- `xaddCommand()` reads the command, and `streamAppendItem()` stores the entry.
- `xreadCommand()` serves both `XREAD` and `XREADGROUP`.

## check: Check yourself

:::quiz
? Two programs read the same stream with XREAD. What does the second one get?
- [ ] Only what the first one left
- [x] The same entries, because reading removes nothing
- [ ] An error, because the stream is in use
> Each program keeps its own bookmark: the last ID that it has read.
? What does the ID `1760000000000-3` tell you?
- [ ] It is entry number 3 of the stream
- [x] The time, and that three other entries got this same millisecond before it
- [ ] The entry has three fields
> The second part starts at 0 for each millisecond. So 3 is the fourth entry.
? A program was off for an hour. How does it get the entries that it missed?
- [x] It asks for everything after the last ID that it had read
- [ ] It can't, they are gone
- [ ] It asks the other programs
> The entries stay in the stream until somebody shortens it.
:::

## challenge: Read only the new orders

:::challenge stream-new

## next: Why is it so small?

You can write and read a stream. The next lesson looks inside: how Redis packs the entries, and why deleting one often frees no memory.

## refs
- src: t_stream.c xaddCommand | XADD
- src: t_stream.c streamNextID | IDs only go up
- src: t_stream.c xreadCommand | XREAD
- doc: https://redis.io/docs/latest/develop/data-types/streams/ | Streams
- doc: https://redis.io/docs/latest/commands/xadd/ | XADD
- doc: https://redis.io/docs/latest/commands/xread/ | XREAD
