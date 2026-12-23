---
title: "Active defragmentation: moving data together"
minutes: 11
summary: When many pages of memory are almost empty, Redis can copy the last blocks from these pages to fuller ones. Then the empty pages go back to the operating system. This is called active defragmentation. It works while Redis answers its clients, and it takes a small part of the time of the main thread. It is turned off until you turn it on.
versions: The pieces of half a millisecond are from Redis 8.12. In Redis 7.0 the work was done in fewer, longer pieces. The settings have the same names in both.
objectives:
- Explain how Redis empties a page
- Predict which blocks move and which stay
- Decide when to turn it on
concepts:
- Fragmentation
- Active defragmentation
- Page
- Block of memory
- Pointer
- Main thread
---
## problem: Six GB of data in eleven GB of memory

Over a week, the values on a server grew from about 80 to about 200 bytes. Redis has 6 GB of data now, but the process needs 11 GB. The old, small blocks left gaps, and the new blocks are too big for them.

A restart would pack everything together again. But this server is in use day and night. Can Redis clean up while it works?

## concept: Copy, change the address, delete

Yes. Redis goes through all keys and looks at each block of memory. If a block is on a page that is almost empty, Redis does this:

1. It asks for a new block of the same size, on a fuller page.
2. It copies the bytes.
3. It changes the address in the place that pointed to the old block.
4. It gives the old block back.

When the last block has left a page, the page can go back to the operating system.

It is like a train at night with 12 carriages and two or three people in each. The staff ask some people to move to another carriage. Then the empty carriages can be left at the station.

**Why does Redis do this itself?** The [[allocator]] manages the blocks, but it doesn't know who holds their addresses. If it moved a block alone, Redis would look for it in the old place. Only Redis knows all its own [[pointers|pointer]].

## example: Move or stay?

Copying costs time, so Redis moves only what is worth it. For each block it asks the allocator, which knows how full every page is. Say each page has room for 8 blocks, and the pages with gaps have 2.7 blocks on average.

| The block is on a page | Moves? | Why |
|---|---|---|
| with 1 of 8 blocks | yes | One copy, and the page is empty |
| with 5 of 8 blocks | no | Five copies would be needed to empty it. It is better to fill its gaps |
| with 8 of 8 blocks | no | The page is full, so there is no gap |
| where the allocator puts new blocks now | no | The copy would go to the same page |

The rule is short: **a block moves if its page is not fuller than the average.** (A page may have a little more than the average, up to 12.5%.)

## visual: Empty the pages

:::lab memory defrag

1. Press "Check the next block" three times. Read each time why the block moves or stays.
2. Press "Check all blocks". How many pages are in use now, and how many blocks with data?
3. Go to "Does Redis start this work at all?" and set the gaps to 5%. What happens? Then set them to 100%.

:::reveal What you should see
1. The first block stays, because its page is the one for new blocks. The next two are on pages with few blocks, so they move to page 1.
2. The 33 blocks need only 6 pages and not 12. No data is lost. Redis moved 13 blocks, and 20 stayed.
3. With 5% Redis doesn't start, because the gaps are too small to matter. With 100% it may use 25% of the time of the main thread. That is the maximum with the default settings.
:::

## performance: How much time does it take?

The work runs on the [[main thread]], so your clients wait a little longer while it runs. Redis keeps this small in two ways.

**It starts only when it is worth it.** Two things must be true with the default settings:

- The gaps are at least 10% of the data (`active-defrag-threshold-lower`).
- The gaps have at least 100 MB (`active-defrag-ignore-bytes`).

**It works in small pieces.** Redis works for half a millisecond, then it takes a break. The more gaps there are, the shorter the break:

| Gaps, compared with the data | Share of the time | Break after each piece |
|---|---|---|
| 10% | 1% | about 49 ms |
| 55% | 13% | about 3 ms |
| 100% or more | 25% | about 1 ms |

The first and the last share are settings too: `active-defrag-cycle-min` (1) and `active-defrag-cycle-max` (25). If your server is very busy, choose a lower maximum.

## application: When should you turn it on?

```redis
CONFIG SET activedefrag yes
```

- **Turn it on** if `allocator_frag_ratio` stays high for days, and the peak is close to today. Then new data doesn't fill the gaps.
- **Leave it off** after a big delete, if the data will grow again. The new keys fill the gaps, and that costs nothing.
- **It doesn't help** if the memory is not between your data. For empty pages that the allocator keeps, use `MEMORY PURGE`.

`INFO memory` shows the line `active_defrag_running`. It is 0 when nothing is moved, and otherwise the share of the time in percent.

:::note
Active defragmentation works only with the jemalloc that comes with Redis. If your Redis was built without it, `CONFIG SET` answers with an error. (The simulated terminal on this site can't do this work either.)
:::

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `activeDefragAlloc()` in `defrag.c` moves one block: it asks for the hint, copies and frees.
- The hint is a small change that Redis makes to its own copy of jemalloc. The function is called `iget_defrag_hint()`.
- `computeDefragCycles()` checks the two limits and calculates the share of the time.
- A key with more than 1,000 elements is done later, in several pieces. So one very big hash can't stop everything. The setting is `active-defrag-max-scan-fields`.
- If a whole round brings almost nothing, Redis uses 10% less time in the next one.

## check: Check yourself

:::quiz
? Why can't the allocator move the blocks alone?
- [ ] It is too slow
- [x] It doesn't know where Redis keeps the addresses of the blocks
- [ ] Only the operating system may move memory
> After a move, the address must be changed too. Only Redis knows where it is stored.
? The pages with gaps have 3 of 8 blocks on average. A block is on a page with 6. What does Redis do?
- [ ] It moves the block
- [x] It leaves the block, because the page is fuller than most
- [ ] It moves all six blocks at once
> To empty this page, Redis would have to copy six blocks. Filling its two gaps is cheaper.
? The gaps are 40% of the data, but only 60 MB. What happens with the default settings?
- [ ] Redis uses 9% of the time
- [ ] Redis uses 25% of the time
- [x] Nothing. The gaps must also have at least 100 MB
> Both conditions must be true before Redis starts.
:::

## challenge: Will it help?

:::challenge defrag-or-not

## next: What if the memory is full?

Now you know how Redis uses its memory and how it gives some back. But at some point the data itself reaches the limit. The next lesson shows what Redis does then.

## refs
- src: defrag.c activeDefragAlloc | Moves one block
- src: defrag.c computeDefragCycles | The two limits, and the share of the time
- src: redis.conf active-defrag-threshold-lower | The settings and what they mean
- doc: https://redis.io/docs/latest/commands/memory-purge/ | MEMORY PURGE
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/ | How Redis gets memory and gives it back
