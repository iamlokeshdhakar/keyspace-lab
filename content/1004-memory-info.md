---
title: Reading INFO memory and MEMORY DOCTOR
minutes: 12
summary: The command INFO memory shows about sixty numbers. Seven of them are enough to find most problems. They tell you whether there are gaps, whether something big was deleted, and whether clients or replicas need the memory. Redis can also check itself, with MEMORY DOCTOR, but there are problems that this command doesn't see.
versions: The checks of MEMORY DOCTOR are the same in Redis 7.0 and 8.12. The word "slaves" in the names of some lines is an old word for replicas.
objectives:
- Find the seven most useful lines of INFO memory
- Tell gaps, a big delete, slow replicas and swap apart
- Say what MEMORY DOCTOR checks, and what it doesn't see
concepts:
- used_memory
- RSS
- Peak memory
- Overhead
- Fragmentation
- Swap
---
## problem: Three people, three opinions

It is three in the morning. A computer has 10 GB of memory, and the Redis process uses 8.8 GB of it. But `used_memory` says only 3 GB.

One person wants to restart Redis. Another one wants to buy a bigger computer. A third one says that nothing is wrong. Who is right? Seven numbers can tell you.

## concept: Seven lines to look at

`INFO memory` prints many lines. Begin with these:

| Line | What it tells you |
|---|---|
| `used_memory` | What Redis has asked for: your data and the overhead |
| `used_memory_peak` | The highest value that `used_memory` ever had. This is the [[peak|peak memory]] |
| `used_memory_rss` | What the operating system has really given to Redis ([[RSS]]) |
| `mem_fragmentation_ratio` | RSS ÷ used_memory |
| `allocator_frag_ratio` | How big the gaps between the data are. 1.00 means that there are none |
| `mem_clients_normal` | What the connected clients need |
| `mem_clients_slaves` | Changes that replicas have not read yet |

Think of a doctor who takes your temperature, your pulse and your blood pressure. One number alone says little. Together they show what is wrong.

## example: What happened at three in the morning?

These are the numbers of the server from the beginning:

```text
used_memory              3.00 GB
used_memory_peak         9.00 GB
used_memory_rss          8.80 GB
allocator_frag_ratio     2.80
```

Ask one question after the other:

1. **Is RSS much higher than `used_memory`?** Yes. 8.8 ÷ 3 = 2.93.
2. **Was there much more data before?** Yes. The peak is 9 ÷ 3 = 3 times as high.
3. **Are there gaps?** Yes. The `allocator_frag_ratio` is 2.80.

So a program deleted about two thirds of the data, and the gaps are still there. If the data will grow again, the new keys fill the gaps. The third person is right: nothing has to be done at night.

## visual: Six servers

:::lab memory info

1. Look at Server 1. Is anything wrong? Choose an answer.
2. Compare Server 2 and Server 3. Both have many gaps. Which line shows that something different happened there?
3. Choose Server 5, and find what is wrong. Then press "Ask MEMORY DOCTOR". Does the doctor see it?
4. Do the same with Server 6.

:::reveal What you should see
1. No. RSS is only 15% higher than `used_memory`.
2. The peak. On Server 2 it is close to `used_memory`, so the data is spread over too many pages. On Server 3 it is three times as high, so a lot was deleted.
3. The clients need 760 MB, but the doctor reports nothing. It looks at the average for one client, and that is only about 97 KB.
4. RSS is smaller than `used_memory`, so a part of Redis is on the disk. The doctor reports nothing here either.
:::

## concept: What MEMORY DOCTOR does

The command `MEMORY DOCTOR` reads the same numbers and answers with a short text. (It calls you Sam. That is a joke of the developers.)

It has eight checks. Each one has a limit. Here are the five that you will see most often:

| It reports | If |
|---|---|
| The peak was much higher | The peak is more than 1.5 times `used_memory` |
| RSS is much higher than the data | The ratio is above 1.4, and the difference above 10 MB |
| There are many gaps | `allocator_frag_ratio` is above 1.1, and the gaps have more than 10 MB |
| Clients need much memory | More than 200 KB for each client, on average |
| Replicas need much memory | More than 10 MB of changes wait for replicas |

If `used_memory` is under 5 MB, it checks nothing and says that the server is almost empty.

**The doctor doesn't see everything:**

- **[[Swap]].** It only looks for ratios that are too high. A ratio below 1 is a serious problem, but no check looks for it.
- **Many small clients.** 8,000 clients with 97 KB each need 760 MB together. But the average is below 200 KB.

So no report doesn't mean that there is no problem. Look at the seven lines yourself.

## application: What to do then

| What you see | What to do |
|---|---|
| Gaps, and a peak that is much higher than today | Wait, if the data will grow again |
| Gaps, and a peak close to today | [Active defragmentation](/learn/memory-defrag), the next lesson |
| `mem_clients_slaves` is large | A replica reads too slowly. `INFO replication` shows which one |
| `mem_clients_normal` is large | `CLIENT LIST` shows the memory of each client as `tot-mem`. Often there are too many connections |
| The ratio is below 1 | Act now. Give the computer more memory, or delete data |
| The ratio is 10, but `used_memory` is under 5 MB | Nothing. The program itself needs a few megabytes |

:::note trap
Don't set an alarm for the ratio alone. On a small server it is always high. Combine it with the size: "the ratio is above 1.5, and more than 1 GB is not used for data".
:::

## internals: Two more ratios

This part is for people who like to read code. You don't need it for the questions.

The way from your data to RSS has three steps, and there is one ratio for each:

- `allocator_frag_ratio`: gaps between the blocks, on pages that are in use.
- `allocator_rss_ratio`: empty pages that the allocator keeps for later. The command `MEMORY PURGE` asks it to give them back.
- `rss_overhead_ratio`: everything outside the allocator, such as the program itself.

`getMemoryOverheadData()` in `object.c` collects the numbers. `INFO memory`, `MEMORY STATS` and `MEMORY DOCTOR` all use this function. The three checks that are not in the table above look at the last two ratios, and at the number of stored scripts (more than 1,000).

## check: Check yourself

:::quiz
? used_memory is 3 GB, the peak is 9 GB and RSS is 8.8 GB. What probably happened?
- [ ] The computer has too little memory
- [x] Somebody deleted a lot of data, and the gaps are still there
- [ ] Redis has a memory leak
> The peak shows that there was three times as much data before.
? MEMORY DOCTOR reports no problem. Can a part of Redis still be on the disk (swap)?
- [x] Yes. The doctor doesn't look for a ratio below 1
- [ ] No. It would report a high RSS
- [ ] No. Redis stops when there is not enough memory
> All its checks look for numbers that are too high. Swap makes the ratio too low.
? `mem_clients_slaves` is 1.2 GB. What does this mean?
- [ ] 1.2 GB of keys are only for replicas
- [ ] The replicas need more memory than the primary
- [x] A replica is slow, and 1.2 GB of changes wait for it
> The primary keeps these changes until the replica has read them.
:::

## challenge: Read the numbers

:::challenge read-info

## next: Fill the gaps while Redis works

If there are many gaps and new data doesn't fill them, Redis can move the data together by itself. The next lesson shows how it does this without stopping.

## refs
- src: object.c getMemoryOverheadData | Collects the numbers
- src: object.c getMemoryDoctorReport | The checks of the doctor and their limits
- src: server.c genRedisInfoString | Prints INFO
- doc: https://redis.io/docs/latest/commands/info/ | INFO, with all lines of the memory part
- doc: https://redis.io/docs/latest/commands/memory-doctor/ | MEMORY DOCTOR
- doc: https://redis.io/docs/latest/commands/memory-stats/ | MEMORY STATS
