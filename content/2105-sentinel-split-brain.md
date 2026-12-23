---
title: Two primaries at once
minutes: 11
summary: If the network breaks in two, the old primary may go on working on the smaller side, while the Sentinels promote a new one on the bigger side. All changes on the old one are thrown away later. The setting min-replicas-to-write makes the old primary stop after a few seconds.
versions: The same in every version.
objectives:
- Explain how two primaries can exist, and which changes are lost
- Limit the loss with min-replicas-to-write
- Say what Sentinel doesn't promise
concepts:
- Split brain
- Primary
- Failover
- Confirmed change
- Replication lag
---
## problem: The primary that heard nothing

A network cable breaks. On one side are the old primary and one web server. On the other side is everything else.

The bigger side does the right thing: it votes and promotes a replica.

But the old primary isn't broken. It hears nothing of the vote. The web server next to it goes on selling, and gets `OK` for every order. Ten minutes later the cable is repaired. And all these orders are gone.

## concept: Two servers, one future

This is called a **[[split brain]]**: two servers accept changes for the same data.

Imagine two people who both work on a copy of the same text, without knowing of each other. In the end only one copy is kept. All the work in the other one was for nothing.

Sentinel doesn't mix the two. The newer decision wins, and the old primary becomes a replica. It throws away its data and copies the new primary.

So the vote doesn't prevent two primaries. It only decides which of them stays.

## example: We froze a primary

We stopped the process of a primary for 9 seconds, without ending it. The Sentinels promoted a replica. Then we let the old one go on, and sent changes to it directly:

```text
old primary took 178 changes in 10 seconds
then: READONLY You can't write against a read only replica.
on the new primary: none of the 178
```

For 10 seconds, the old one said "OK" 178 times. Then the Sentinels made it a replica, and all 178 were gone.

Such a pause really happens: a virtual machine is moved, or the computer runs out of memory.

## visual: Cut the network

:::lab sentinel split

1. Press "1 second later" a few times. Then cut off computer 1, and press "10 seconds later" three times. How many primaries are there?
2. Look at "OK, but lost". It keeps growing. Why?
3. Press "Repair the network" and "10 seconds later" twice. What does R1 do with its changes?
4. Press "Reset". Turn on `min-replicas-to-write 1`, and set the longest silence of a replica to 3 s. Do step 1 again.

:::reveal What you should see
1. Two: R1 and R2.
2. The program next to computer 1 can only reach R1. Each of its changes gets an `OK`, but the new primary will never see it.
3. It becomes a replica and throws them away, about 30 changes.
4. The number stops growing after a few seconds. R1 now says `NOREPLICAS` and refuses changes. But the first few are still lost.
:::

## concept: The old primary has to stop itself

Nobody can reach the old primary, so nobody can tell it to stop. But it can notice something itself: its replicas are silent.

```text
min-replicas-to-write 1
min-replicas-max-lag 10
```

In words: accept changes only if at least 1 replica has reported in the last 10 seconds. Otherwise the client gets the error `NOREPLICAS Not enough good replicas to write.`

These settings go on all servers, because each may be the primary one day. Without them, the check is off.

It's not perfect. For up to 10 seconds, the old primary doesn't know that it is alone. So you lose at most about 10 seconds of changes, and not 10 minutes.

## application: Safe or always open?

This protection has a price. If all replicas are gone, the primary refuses changes, although it is healthy itself.

| Your data | What to do |
|---|---|
| Cache, page views, sessions | Leave the check off. A few lost seconds are better than a closed shop |
| Orders, stock | Turn it on, and have two replicas. Then one may break |
| Money | Save it in a database that waits for several servers. Use Redis for quick copies |

With one primary and only **one** replica, the check is risky: if the replica breaks, nobody can write any more. So use it with at least two replicas.

## concept: What Sentinel doesn't promise

- **It doesn't promise that no change is lost.** Copying to replicas always happens a moment later.
- **It doesn't promise that there is only one primary** at every moment. It promises that only one stays.
- **It doesn't make Redis bigger.** There is still one primary for all changes.
- **It isn't a backup.**

If you need locks that must never be given twice, read the lesson about [WAIT](/learn/replication-wait) first. Even that is no full protection.

## internals: A number that is compared

This part is for people who like to read code. You don't need it for the questions.

- Each replica reports once in a second. `refreshGoodSlavesCount()` in `replication.c` counts those whose last report is new enough.
- Before every change, `checkGoodReplicasStatus()` compares this number with your setting. That costs almost nothing.
- `sentinelRefreshInstanceInfo()` in `sentinel.c` sees that an old primary still calls itself primary. It waits 8 seconds, in case there is newer news. Then it sends `REPLICAOF`. In our test it took about 10 seconds.

## check: Check yourself

:::quiz
? The old primary is cut off with one web server for five minutes. min-replicas-to-write is off. What happens to the orders of this web server?
- [ ] They are added to the new primary later
- [x] They get an OK, and later they are thrown away
- [ ] They get an error at once
> The old primary can't know that there is a new one. When it comes back, it copies the new one.
? min-replicas-max-lag is 10. Why can changes still be lost?
- [x] In the first 10 seconds, the primary doesn't notice that it is alone
- [ ] The setting works only on replicas
- [ ] Sentinel turns it off
> The setting limits the loss. It doesn't bring it down to zero.
? You have one primary and one replica, with min-replicas-to-write 1. The replica breaks. What happens?
- [ ] Nothing, the primary is fine
- [ ] The Sentinels start a failover
- [x] The primary refuses all changes
> No replica reports any more. That's why you should have two replicas for this setting.
:::

## challenge: How much can be lost?

:::challenge split-loss

## next: When one primary is too small

Sentinel keeps one primary alive. But what if the data no longer fits into one server? Then you need several primaries, and each takes a part. That is a cluster.

## refs
- src: replication.c refreshGoodSlavesCount | Counts replicas that have reported
- src: replication.c checkGoodReplicasStatus | The check before every change
- src: sentinel.c sentinelRefreshInstanceInfo | Turns an old primary into a replica
- src: redis.conf min-replicas-to-write | How many replicas are needed
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/ | Example setups and their weak points
- doc: https://redis.io/docs/latest/develop/reference/sentinel-clients/ | Rules for programs
