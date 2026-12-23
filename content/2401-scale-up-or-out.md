---
title: A bigger server, or more servers?
minutes: 10
summary: There are four steps when Redis gets too small. First use less. Then take a bigger server. Then let replicas answer reads. Only then share the keys between several primaries. Each step costs more work than the one before, so don't jump to the last one.
versions: The same in every version.
objectives:
- Tell scaling up from scaling out
- Say what each step helps against, and what it doesn't
- Decide for a growing program when to take which step
concepts:
- Primary
- Replica
- Cluster
- Main thread
- Shard
---
## problem: "We're growing. Let's build a cluster!"

A shop has 6 GB of data and 20,000 commands in a second. It grows quickly. Somebody has read about big companies with clusters, and wants one too.

Two months later the shop has six servers, a new client library, and a list of commands that no longer work. One server would still have been enough.

## concept: Four steps

Imagine a small bakery with a long line of customers.

1. **Work smarter.** Don't bake what nobody buys. For Redis: shorter TTLs, no slow commands, no huge values.
2. **A bigger oven.** For Redis: a computer with more memory. This is called **scaling up**, or vertical scaling.
3. **More people at the counter** who all sell the same bread. For Redis: [[replicas|replica]] that answer reads.
4. **A second bakery** that bakes other things. For Redis: several [[primaries|primary]], each with its own part of the keys. This is called **scaling out**, or horizontal scaling. Such a part is also called a **[[shard]]**.

| Step | More memory | More reads | More changes | Work for you |
|---|---|---|---|---|
| 1. Use less | Yes | Yes | Yes | A little, once |
| 2. Bigger server | Yes | Hardly | Hardly | Almost none |
| 3. Replicas for reads | No | Yes | No | Old answers are possible |
| 4. Several primaries | Yes | Yes | Yes | A lot: keys, client, care |

Why does a bigger server hardly help with speed? Because commands run on one [[main thread]]. A computer with 64 processors runs them no faster than one with 4. Only a *quicker* processor helps.

## example: The numbers of the shop

The shop grows by half every month. Each server has a main thread that can do 100,000 of its commands in a second. Redis also needs free memory for snapshots and buffers, so we count one and a half times the data.

| Month | Data | Memory needed | Commands in a second |
|---|---|---|---|
| 1 | 6 GB | 9 GB | 20,000 |
| 3 | 13.5 GB | 20 GB | 45,000 |
| 5 | 30 GB | 46 GB | 101,000 |
| 8 | 103 GB | 154 GB | 342,000 |

In month 3, a server with 16 GB is too small. One with 32 GB costs one phone call. In month 5, the main thread is full. Nine of ten commands are reads, so one replica takes nearly half of the work. Only in month 8 does the shop really need a cluster.

## visual: You decide

:::lab growth shop

1. Press "One more replica" first. Look at "If a server breaks" before and after.
2. Press "Next month" until something is red. Buy what helps, and only that. Go on like this until month 8.
3. In month 5, try "Twice the memory" when the main thread is full. Does it help?
4. When did you need a cluster? How many servers do you pay for now?

:::reveal What you should see
1. Without a replica, the shop stops when its server breaks. That has nothing to do with growing, so do it on the first day.
2. Month 3: more memory. Month 5: more memory again, and reads from the replica. Month 6: more memory. Month 7: a second replica.
3. No. The bar "Main thread" stays where it is.
4. In month 8. No server with more than 128 GB is for sale here, and the main threads are full too. With 3 primaries and 2 replicas each, that's 9 servers.
:::

## application: Rules that save you money

- **Look before you buy.** What is full: the memory, the main thread or the network? [The next lesson](/learn/scale-capacity) shows how to find out.
- **One replica from the first day.** Not for speed, but for the day when the server breaks.
- **Act at 70%, not at 100%.** Every step needs some room while you do it.
- **Prepare the last step early.** You don't need a cluster today. But if you give keys that belong together the same [hash tag](/learn/cluster-slots) from the start, moving later is much easier.

**A bigger server has limits too.** With 200 GB on one server, a [snapshot](/learn/rdb-snapshots), a [full sync](/learn/replication-fullsync) and a restart take very long. Many teams stay below 25 to 50 GB for each server and share the data sooner.

:::note trap
"More servers" doesn't mean "shorter time for one command". One `GET` takes just as long in a cluster with 100 servers. A cluster can only do more of them at the same time.
:::

## internals: Why the main thread is the limit

This part is for people who like to read code. You don't need it for the questions.

All commands go through `processCommand()` and `call()` in `server.c`, one after another, on one thread. The setting [io-threads](/learn/loop-io-threads) gives the reading and sending to helpers. So one server can do more, but the commands themselves still wait for each other.

In the lab, the time for an answer comes from a simple formula for a waiting line: work divided by the free part of the thread. At 50% the line is short. At 90% it's ten times the work, and at 100% it never ends.

## check: Check yourself

:::quiz
? The data fits easily, but the main thread is at 100%. Nine of ten commands are changes. What helps?
- [ ] A computer with twice the memory
- [ ] Three replicas for reads
- [x] Several primaries that share the keys
> Every replica must make all changes, too. Only more primaries share them.
? What does "scaling up" mean?
- [x] Take a bigger computer
- [ ] Take more computers
- [ ] Update Redis
> More computers is "scaling out".
? A server with 16 processors shows 6% load. Redis is slow. Can the processor be the reason?
- [ ] No, 94% are free
- [x] Yes, one of the 16 can be completely full
- [ ] Only during a snapshot
> One of 16 is about 6%. That one runs the main thread.
:::

## challenge: Which step helps?

:::challenge scale-step

## next: Measure first

You have seen that it all depends on what is full. How do you find that out on a real server, and how do you calculate what you need?

## refs
- src: server.c processCommand | One command after another
- src: server.c call | Runs one command
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/ | Several primaries with Redis Cluster
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/ | Use less memory
