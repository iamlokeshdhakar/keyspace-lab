---
title: Comparing recovery time, loss and overhead
minutes: 13
summary: You know two ways to save data, snapshots and the append-only file. Neither of them is best at everything. Write down how much a crash may cost you, and how quickly Redis must be back. Then you can calculate which way fits. If none of them does, a second server helps more than another setting.
versions: The way of calculating is the same in Redis 7 and 8. The speeds in the lab come from a Redis 7.0 test server.
objectives:
- Name the questions that decide between snapshots and the log
- Calculate how long a start takes
- Choose a way of saving for a cache, for carts and for payments
concepts:
- Snapshot
- Append-only file
- appendfsync
- AOF rewrite
- Fork
---
## problem: Two wishes on one page

A team writes down what they want from the Redis behind their shopping carts:

1. A power cut may cost two seconds of changes, not more.
2. After a crash, Redis must be back within five minutes.

The server has 10 GB of data and gets 5,000 changes in a second. Which way of saving fits both wishes? And what does it cost?

## concept: Four questions

**1. How much can a crash lose?** It depends on what goes wrong. If only the Redis process stops, Linux still writes what it has. If the power is cut, that is gone too.

**2. How long does the start take?** Redis answers no commands until the data is in memory.

**3. How much work is it while Redis runs?** Each snapshot writes all data again. The log writes only the changes, but it must be made small now and then.

**4. How hard is it to look after?** A snapshot is one file that you can copy at any time. The log is a folder with several files that belong together.

| | Snapshots | Log (append-only file) |
|---|---|---|
| Loss in a power cut | Minutes | About a second, or nothing with `always` |
| Start | Quick | Slower: first the base file, then all changes since |
| Work for the disk | All data, again and again | Each change, and now and then all data |
| Size on the disk | Small | Up to twice as much, and more during a rewrite |
| To look after | Easy | A little harder |

It is like a car. You can have it fast, cheap or big, but not all three. So first decide what you need.

## example: How long does the start take?

Take the 10 GB from the beginning. The file for this data has about 4 GB. A test server loaded 60 MB of such a file in a second, and repeated 500,000 commands of the log in a second.

**Snapshot:**

```text
4,096 MB ÷ 60 MB = 68 seconds
```

**Log:** Redis loads the base file first, which is a snapshot. Then it repeats the changes since the last rewrite. In the worst case these are as big as the base file, because then Redis starts the next rewrite. Each change needs about 80 bytes:

```text
base file                               68 seconds
4,096 MB ÷ 80 bytes = 51 million changes
51 million ÷ 500,000                   102 seconds
                                       ---
together                               170 seconds, almost 3 minutes
```

So the log needs more than twice as long here. But it still fits the five minutes.

## visual: Which way fits?

:::lab durability

1. "Carts in a shop" is chosen. Which ways fit? Why don't snapshots alone?
2. Choose "Only Redis stops". Which way fits now that didn't fit before?
3. Choose "Payments". What is left?
4. Choose "Big and busy". Does anything fit?

:::reveal What you should see
1. Three: the log with `always`, the log with `everysec`, and snapshots together with the log. Snapshots alone can lose about 8 minutes.
2. The log with `no`. The changes are in the memory of Linux, and Linux is still running.
3. Only the log with `always`. All other ways can lose at least two seconds in a power cut.
4. Nothing. With 100 GB, even a snapshot needs 11 minutes to load. No setting can change this.
:::

## application: What to choose

| Your data | A good choice | Why |
|---|---|---|
| A cache that can be made again | Nothing, or a snapshot now and then | A crash costs only time. With a snapshot the cache doesn't start empty |
| Carts, logins, counters | The log with `everysec`, and snapshots for backups | One or two seconds are lost at most, and only in a power cut |
| Payments and bookings | The log with `always`, and a copy on a second server | No confirmed change is lost. Or use a database that is made for this |
| Data that hardly ever changes | Snapshots | The log would add nothing |
| Very much data that must always be there | The log, and a [[replica]] | Loading takes too long. A second server takes over in seconds |

**Remember the last line.** Saving to the disk protects your data. It doesn't keep your website running. For this you need a second server that is ready. [A later lesson](/learn/replication-failover) shows how it takes over.

## performance: What the ways cost

Each hour, the snapshots of the carts write about 36 GB to the disk: 9 times 4 GB. The log writes 1.4 GB of changes and a few rewrites, so about 3 GB together. For most servers, this is not much.

The [[fork]] matters more. At the start of each snapshot and each rewrite, Redis stands still for a moment. We measured 12 milliseconds for one GB. On older virtual machines it can be 20 times as much. Look at `latest_fork_usec` in `INFO stats` to see your own number.

## internals: Where the numbers come from

This part is for people who like to read code. You don't need it for the questions.

- **Loss with snapshots:** the last good save, the waiting time of the rule, and the save that was not finished. `serverCron()` counts from the end of the last save.
- **Loss with the log:** `flushAppendOnlyFile()` decides when the disk is asked. With `everysec` and a slow disk, it can wait up to two seconds.
- **Changes in the log:** a rewrite starts when the files are twice as big as after the last one, and larger than 64 MB.

## check: Check yourself

:::quiz
? Only the Redis process stops, and the computer goes on running. The setting is everysec. How much is lost in a normal case?
- [ ] Up to one second
- [x] No confirmed change
- [ ] Everything since the last snapshot
> Each change is in the memory of Linux before the client gets its answer.
? Why does a start with the log often take longer than with a snapshot?
- [ ] The log must be downloaded first
- [x] After the base file, Redis repeats all changes since the last rewrite
- [ ] Redis checks each command with the clients
> The base file is a snapshot itself. The changes come on top.
? You have 100 GB, and Redis must be back in 30 seconds after a crash. What helps?
- [ ] Snapshots every minute
- [ ] The log with always
- [x] A second server with a copy that takes over
> No file of this size can be loaded in 30 seconds. A second server already has the data in memory.
:::

## challenge: How much can a snapshot lose?

:::challenge durability-loss

## next: Why not both?

You don't have to choose. Many servers use snapshots and the log at the same time. The next lesson shows what each of them is good for then, and which one Redis loads.

## refs
- src: aof.c flushAppendOnlyFile | When a change reaches the disk
- src: server.c serverCron | Starts snapshots and rewrites
- src: server.c redisFork | Measures how long a fork takes
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | Persistence: the good and bad sides of both
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/ | How long a fork takes on different computers
