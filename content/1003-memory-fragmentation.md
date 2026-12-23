---
title: Why Redis can use more memory than your data
minutes: 13
summary: Redis gets memory from the operating system in pages. A page can go back only when everything on it has been deleted. So after you delete many keys, a lot of memory can stay with Redis. Often this is no problem, because new keys fill the gaps. One number, the fragmentation ratio, helps you to see whether you have to do something.
versions: The numbers and settings in this lesson are the same in Redis 7, 8 and 8.12.
objectives:
- Explain the difference between used_memory and RSS
- Say why memory can stay in use after you delete keys
- Read the fragmentation ratio and decide what to do
concepts:
- used_memory
- RSS
- Page
- Fragmentation
- Active defragmentation
- Swap
- maxmemory
---
## problem: You deleted half of the keys, and nothing happened

A server has 8 GB of data. You delete half of the keys. Redis now reports 4 GB of data. But the operating system says that the Redis process still uses 8 GB.

Is this a mistake in Redis? Does it lose memory? (Programmers call that a [[memory leak]].) Usually it is neither. The two programs count different things.

## concept: Two numbers

You can see both numbers with the command `INFO memory`:

- **`used_memory`** is what Redis has asked for: your data and the overhead. Redis counts it.
- **`used_memory_rss`** is what the operating system has really given to the Redis process. It is called [[RSS]], which is short for "resident set size".

RSS is usually a little higher. After you delete many keys, it can be much higher.

## concept: Why the memory stays

The operating system gives memory in [[pages|page]] of usually 4 KB. The [[allocator]] cuts each page into small blocks for your keys. A page can go back to the operating system only when **all** its blocks are free.

Think of a hotel with 20 floors and 16 rooms on each floor. The owner wants to turn off the lights and the heating on empty floors. Half of the guests leave. If they leave from rooms all over the hotel, there is still somebody on every floor, and no floor can be closed. If the guests of the ten lowest floors leave, ten floors can be closed.

The floors are the pages, and the guests are your keys. When keys are deleted here and there, almost every page still has some that stay. The free room between them is called [[fragmentation]].

## visual: Pages with gaps

At the beginning, 20 pages are full and 4 are empty.

:::lab memory pages

1. Leave "How much to delete" at 50% and press "Delete blocks here and there". How many pages are in use now?
2. Press "Add 48 blocks". Does Redis need new pages?
3. Press "Reset", and then "Delete neighbouring blocks". What is different?

:::reveal What you should see
1. Still 20 pages, although half of the data is gone. "Memory in use ÷ data" goes from 1.00 to 2.00. So Redis has twice as much memory as the data needs.
2. No. The new blocks go into the gaps, and the number gets better: 1.54. This is why you often don't have to do anything.
3. Now 10 pages are empty and can go back. The number stays at 1.00.
:::

## example: Calculate the ratio

`INFO memory` also shows the **fragmentation ratio**, with the name `mem_fragmentation_ratio`. It is a simple division:

```text
ratio = used_memory_rss ÷ used_memory
```

**Server A** has 5 GB of data, and RSS is 6 GB. The ratio is 6 ÷ 5 = 1.2. That is normal.

**Server B** has 5 GB of data, and RSS is 10 GB. The ratio is 10 ÷ 5 = 2.0. Half of its memory isn't used for data. Now ask one more question: will new data fill the gaps soon? If yes, wait. If no, do something about it.

**Server C** has 1 MB of data, and RSS is 8 MB. The ratio is 8, but there is no problem. The Redis program itself needs a few megabytes, and there is almost no data to compare with.

## application: What to do

| Ratio | What it usually means | What to do |
|---|---|---|
| About 1.0 to 1.5 | Normal | Nothing |
| Much higher, but the server is almost empty | The program itself needs a few megabytes | Nothing |
| Above 1.5 with gigabytes of data, and the gaps get filled again | You deleted a lot, and new data is coming | Wait. The ratio falls by itself |
| Above 1.5 with gigabytes of data, and the gaps do not get filled | The new values don't fit into the old gaps | Turn on active defragmentation |
| Below 1.0 | A part of Redis is on the disk and not in memory | Give the server more memory, or store less |

**When do gaps not get filled?** Each page holds blocks of one size. Say your keys needed blocks of 80 bytes. You delete a million of them, and all new keys need 160 bytes. The new keys don't fit into the old gaps, so Redis takes new pages. The old pages stay almost empty.

**Active defragmentation** is a job that Redis does while it runs. It copies data from pages with many gaps to fuller pages. Then the old pages are empty and can go back. [A later lesson](/learn/memory-defrag) shows how it works, and when to turn it on.

**Below 1.0 is the serious case.** The computer has too little memory. So the operating system has put a part of Redis on the disk. This is called [[swap]]. When a client asks for that data, Redis has to wait for the disk, and all other clients wait too.

:::note
A restart also removes all gaps, because Redis then loads its data page by page. If you have a [[replica]], you can let it take over first, so that your users don't notice the restart. [A later lesson](/learn/replication-failover) shows how that works.
:::

## performance: Leave free room above the limit

The setting [[maxmemory]] says how much memory Redis may use for data. But it limits `used_memory`, and not RSS.

**An example.** You set `maxmemory 10gb`, and the ratio is 1.3. Then the process needs 10 × 1.3 = 13 GB from the operating system. While Redis saves a [[snapshot]], it can need even more. A computer with 12 GB of memory is too small for that.

So don't set `maxmemory` to the whole memory of the computer. Keep some of it free, watch RSS for a while, and then adjust the limit.

## internals: What maxmemory doesn't count

This part is for people who like to read code. You don't need it for the questions.

`maxmemory` leaves out two things: the [[buffer]] with changes that wait for the append-only file, and a part of the buffers for replicas. That part is what goes beyond the replication [[backlog]]. In the source code, this is in `freeMemoryGetNotCountedMemory()`.

## check: Check yourself

:::quiz
? used_memory is 6 GB, and RSS is 4 GB. What is happening?
- [ ] Redis has made the values smaller
- [x] A part of the data is on the disk, because the computer has too little memory
- [ ] There are no gaps, so everything is perfect
> 4 ÷ 6 is about 0.67. Below 1.0, some data isn't in memory. Expect very slow answers.
? You delete every second key. Why doesn't RSS get smaller?
- [ ] Redis keeps deleted values so that you can bring them back
- [x] Almost every page still has some data on it, and only empty pages can go back
- [ ] The operating system updates RSS only once an hour
> The free blocks are not lost. Redis uses them for new keys.
? The ratio is 1.8 because you deleted a lot this morning. The same kind of data is coming in again. What should you do?
- [x] Wait, because the new data fills the gaps
- [ ] Give the server more memory
- [ ] Restart Redis at once
> The new values have the same size as the old ones, so they fit into the gaps.
:::

## challenge: What does this server need?

:::challenge frag-ratio

## next: More numbers, and a doctor

You know the two most important numbers. `INFO memory` has many more, and Redis even has a command that looks for problems. The next lesson shows how to read them.

## refs
- src: zmalloc.c zmalloc_get_rss | Asks the operating system for RSS
- src: evict.c getMaxmemoryState | What maxmemory counts
- src: evict.c freeMemoryGetNotCountedMemory | What it leaves out
- doc: https://redis.io/docs/latest/commands/info/ | All lines of INFO memory
- doc: https://redis.io/docs/latest/commands/memory-purge/ | MEMORY PURGE
