---
title: Streams and consumer groups
minutes: 11
summary: A group is a team that shares the entries of a stream. Each entry goes to only one worker of the team. A second team gets everything again. The group remembers what it has given out, and an entry counts as pending until the worker says XACK.
versions: Streams came with Redis 5.0. The number lag came with 7.0.
objectives:
- Share the work of a stream between several workers
- Tell a second worker from a second group
- Read the numbers pending and lag
concepts:
- Stream
- Consumer group
- Pending entry
- Acknowledge
- Lag
---
## problem: Two teams, one list of orders

Every order must be paid. That's slow, so three workers should share it. And every order must also go into the search, but one worker can do that alone.

- With a **list**, an order is gone as soon as one worker has taken it. The search never sees it.
- With **Pub/Sub**, all three workers get every order.

You need both: share the work inside a team, and repeat it for each team.

## concept: One logbook, several bookmarks

You know [the stream](/learn/streams-basics): a logbook, in which reading removes nothing.

A **consumer group** is a team with one common bookmark. When a worker asks "Is there something new for me?", they get the next entry, and the bookmark moves on. So the next worker gets another one.

The group also writes a list: which worker has which entry, and since when. Such an entry is called **pending**. Only when the worker says "I'm finished", with `XACK`, is it crossed off this list.

```redis
XGROUP CREATE orders billing 0
XREADGROUP GROUP billing ana COUNT 1 STREAMS orders >
XACK orders billing 1-0
```

- `0` means: begin with the first entry. With `$`, the group would get only what comes from now on.
- `>` means: something that nobody in this team has had yet.
- `ana` is the name of the worker. You don't have to register it.

## example: On a real server

There are four orders in the stream. Two workers ask for one each:

```text
> XREADGROUP GROUP billing ana COUNT 1 STREAMS orders >
1-0  order 1
> XREADGROUP GROUP billing ben COUNT 1 STREAMS orders >
2-0  order 2
> XACK orders billing 1-0
(integer) 1
> XLEN orders
(integer) 4
```

Ana and Ben have got different orders. And after `XACK`, there are still four entries in the stream. **`XACK` deletes nothing.** It only says: this team is finished with it.

## visual: Share and repeat

:::lab messaging groups

1. Let `ana` and `ben` each press "Read one". Did they get the same order?
2. Now let `indexer` read. It belongs to the group `search`. Which order does it get?
3. Press "Work and XACK" on `ana`. Which number changes? Is the entry gone from the stream?
4. Press "Crash" on `ben`, and let `ana` read again. Does she get the order that Ben had?

:::reveal What you should see
1. No. Ana has order 1, and Ben has order 2.
2. Order 1. Another group has its own bookmark and begins at the start.
3. "billing: pending" goes from 2 to 1. The entry is still in the stream, and now it's marked as done.
4. No, she gets the next new one. Ben's order stays pending. [The lesson after the next](/learn/streams-recovery) shows how to rescue it.
:::

## concept: Two numbers that you should watch

`XINFO GROUPS orders` shows how a team is doing:

| Number | What it counts | If it grows |
|---|---|---|
| `lag` | Entries that nobody in the team has had yet | You have too few workers, or they are too slow |
| `pending` | Given out, but no `XACK` yet | Workers crash, hang, or forget `XACK` |

These are two different problems. More workers help against the first one, but not against the second.

:::note trap
Sometimes `lag` is empty (nil). Then Redis can't say it exactly, for example because entries in the middle were deleted. Empty doesn't mean 0. Your alarm should know the difference.
:::

## application: Good to know

- **The order of the entries.** They are given out in order. But with three workers, order 2 can be finished before order 1. If this matters for a customer, give all entries of this customer to the same worker, for example with one stream for each part of the customers.
- **After a restart,** a worker first asks for its own old entries. For that, it writes `0` in place of `>`.
- **Names of workers.** If each new container invents a new name, old names pile up in the group. Give them fixed names, like `worker-1`.
- **Only one team, and no history?** Then [a list](/learn/lists-queue) is simpler.

## internals: Two trees

This part is for people who like to read code. You don't need it for the questions.

`streamCG` is the group. It has the last ID that was given out, a counter, and a tree of pending entries. Each worker has a second tree with only its own. For each pending entry, there is a small record, `streamNACK`: who has it, since when, and how often it was given out.

`xreadgroupCommand()` moves the bookmark and writes into both trees. `xackCommand()` removes the record from both.

## check: Check yourself

:::quiz
? A group has three workers. You add a second group with one worker. How often is each new entry given out, if nothing goes wrong?
- [ ] Once
- [x] Twice
- [ ] Four times
> Once for each group. Inside a group, only one worker gets it.
? What does XACK do with the entry?
- [ ] It deletes it from the stream
- [x] It takes it off the list of pending entries of this group
- [ ] It gives it to the next worker
> The entry stays, because other groups may still need it.
? pending is always near 0, but lag grows all day. What helps?
- [ ] Look for a missing XACK
- [x] More workers, or faster ones
- [ ] Delete the group and create it again
> What is given out gets finished. It's just given out too slowly.
:::

## challenge: Read the numbers

:::challenge group-numbers

## next: The logbook gets thick

Nothing is ever removed. So how long should entries stay, and what if you cut off too much?

## refs
- src: stream.h streamCG | A group
- src: stream.h streamNACK | A pending entry
- src: t_stream.c xackCommand | XACK
- src: t_stream.c streamReplyWithCGLag | Calculates the lag
- doc: https://redis.io/docs/latest/develop/data-types/streams/ | Streams and consumer groups
- doc: https://redis.io/docs/latest/commands/xreadgroup/ | XREADGROUP
