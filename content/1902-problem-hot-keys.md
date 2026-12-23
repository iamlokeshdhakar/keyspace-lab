---
title: Hot keys
minutes: 11
summary: A hot key is used so often that one server can't keep up, even if each command is quick. More servers don't help, because one key lives on one server. Keep a copy in your programs, read from replicas, or split a counter into several keys.
versions: HOTKEYS came with Redis 8.6. Before that, use redis-cli --hotkeys with an LFU policy.
objectives:
- Explain why more servers don't help with a single key
- Notice a hot key although the slow log is empty
- Choose the right solution for reading and for writing
concepts:
- Hot key
- Main thread
- Client-side caching
- Replica
- Cluster
---
## problem: 90 bytes stop the shop

`flag:checkout` holds 90 bytes. It says whether customers can pay with a new method. Every program reads it for every request.

Then comes the big sale. 140,000 times in a second, somebody asks for this one key. Requests get no answer in time. And the team has a [[cluster]] of 16 servers! 15 of them have almost nothing to do.

## concept: One key, one server, one thread

A supermarket opens ten cash desks. But everybody wants bread, and there is only one bread counter. The ten cash desks don't help.

One key lives on one server, and this server runs commands on one [[main thread]]. If more requests come for this key than one thread can answer, the key is **hot**.

There are two kinds:

| | Examples | Why it's hard |
|---|---|---|
| Read very often | settings, prices, the start page | Everybody needs the same value |
| Written very often | one counter for everything, one ranking | Every change must go to the same place |

How much can one server do? In our tests, Redis 7.0.15 answered about 110,000 to 150,000 single `GET` commands in a second, on a computer with 4 cores. With pipelines it was many more. The number for your server is different, but there is always a limit.

## visual: The slow log is empty

:::lab incident hotkey

1. Press `SLOWLOG GET 3`. What do you see?
2. Press `HOTKEYS`. How much of the time does the first key take?
3. Choose the cause, and choose "Keep eight copies of the busiest key on this server". Does it help?
4. Press "Next incident" and choose "Keep the busiest key in the program for one second".

:::reveal What you should see
1. Nothing. Each command is quick, so there is nothing to write down.
2. About 70%.
3. No. Eight names are still eight times the same main thread.
4. That works. 9 of 10 reads never reach Redis any more. The price: a program may use the old value for one more second.
:::

## concept: Solutions for reading

**1. Keep a copy in the program.** This is the strongest solution. A copy for one second is enough: 50 programs then ask at most 50 times in a second, and not 140,000 times. If one second is too old, let Redis tell you about changes. This is [[client-side caching]], and [Module 16](/learn/net-client-caching) shows how.

**2. Read from replicas.** With two [[replicas|replica]] you have three servers for reading. A replica can be a moment behind. [Module 20](/learn/replication-lag) explains why.

**3. Several copies on several servers.** In a cluster, save the value as `flag:checkout:1` to `flag:checkout:8`. Each program reads one of them by chance. The copies must be on **different** servers, and every change has to go to all eight.

## example: Split a counter

Copies don't help with writing. A shop counts all page views with `INCR views`. Better are 16 counters:

```redis
INCR views:7        # each program picks a number from 0 to 15 by chance
```

If you want the total, add all 16:

```redis
MGET views:0 views:1 views:2 ...   # then add the numbers in your program
```

In a cluster, the 16 counters are spread over the servers. Now a write costs the same as before, but reading the total costs 16 times as much. That's fine, because you write a thousand times for each time you read.

Even simpler: each program counts for itself, and sends `INCRBY views 523` once in a second.

## application: Which solution for which key?

| Key | Solution |
|---|---|
| Settings and switches | Copy in the program for a few seconds |
| Start page, prices | Copy in the program, with a message for changes |
| One big counter | Collect in the program, or split into several keys |
| A ranking for a whole game | Split by region, and join the parts for the display |
| A limit for all users together | Give each server its own part of the limit |

**Look out for it early.** A key such as `user:42` grows with one user. A key such as `config:shop` grows with **all** users. The second kind becomes hot one day.

:::note trap
Don't add a cache to every key. A key that is read a few thousand times in a second isn't hot. Every copy can be out of date, and that costs you work and mistakes.
:::

## internals: How the cluster shows it

This part is for people who like to read code. You don't need it for the questions.

`CLUSTER SLOT-STATS` came with Redis 8.2. It shows for each [[hash slot]] how much processor time and network it used. You need the setting `cluster-slot-stats-enabled yes` for that.

`clusterSlotStatsAddCpuDuration()` in `cluster_slot_stats.c` adds the time of each command to its slot. One slot with a very high number is a sign for a hot key.

## check: Check yourself

:::quiz
? One key is too hot. The team goes from 4 to 8 servers in the cluster. What happens?
- [x] Nothing gets better, the key is still on one server
- [ ] Each server answers half of the reads
- [ ] The key is split into two halves
> A cluster spreads keys, not the reads of a single key.
? Why is the slow log empty although Redis can't keep up?
- [ ] The log is broken
- [x] Each single command is quick, there are just too many
- [ ] Reads are never written down
> INFO commandstats or HOTKEYS show it, because they add everything up.
? What helps a counter that is written 300,000 times in a second?
- [ ] More replicas
- [ ] A copy in the program
- [x] Several counters, and add them when you read
> Replicas and copies only help with reading. Every write still has to go to the primary.
:::

## challenge: Choose the solution

:::challenge hot-solution

## next: The moment when a key disappears

A hot key in a cache has one more weak moment: when its time to live is over. The next lesson shows what happens then.

## refs
- src: cluster_slot_stats.c clusterSlotStatsAddCpuDuration | Adds up the time for each slot
- src: hotkeys.c hotkeysCommand | HOTKEYS
- src: tracking.c trackingInvalidateKey | Tells programs that a copy is out of date
- doc: https://redis.io/docs/latest/commands/hotkeys/ | HOTKEYS
- doc: https://redis.io/docs/latest/commands/cluster-slot-stats/ | CLUSTER SLOT-STATS
- doc: https://redis.io/docs/latest/develop/reference/client-side-caching/ | Copies in the program
