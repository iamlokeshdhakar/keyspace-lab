---
title: A replica takes over
minutes: 12
summary: When a primary is officially down, its replicas ask the other primaries for their votes. The replica with the most data asks first. With more than half of the votes, it takes the slots. In our test this took only one second. Nearly all of the 7.7 seconds without service was waiting before that.
versions: Mostly the same in Redis 7 and 8. In 8.12, a replica that has just been moved to another primary must finish copying before it may ask.
objectives:
- Say why the best replica asks first
- Explain how a primary decides whether to vote
- Do a failover by hand without losing changes
concepts:
- Cluster
- Replica
- Failover
- Offset
- Epoch
- Majority
---
## problem: Two replicas, one job

Primary A is down. It had two replicas. A1 has a slow line, and the newest changes are missing there. A2 has everything.

Both are ready to take over. But only one may do it, and it should be A2. There is no boss who compares them.

## concept: Whoever is better asks sooner

The trick is simple. A replica doesn't ask at once. It waits:

```text
half a second
+ a random part, up to another half second
+ one second for each replica that has more data
```

- The **first part** makes sure that everybody has heard that A is down.
- The **random part** stops two replicas from asking at the same moment.
- The **last part** gives the best one a head start of a second.

Think of a race in which the better runner starts earlier. Usually they win. But if they fall, somebody else wins, and that's fine too.

## concept: The vote

1. The replica opens a new round. The number of the round is called [[epoch]], as with [Sentinel](/learn/sentinel-failover).
2. It asks all **primaries** for their vote. Each one has one vote in each round.
3. With more than half of the votes, it wins. **The primary that is down still counts in the total.**
4. It takes the slots and tells everybody.

| Primaries | Votes that it needs |
|---|---|
| 3 | 2 |
| 5 | 3 |
| 7 | 4 |

When the old primary comes back, it hears that its slots have a new server, with a higher number. So it becomes a replica.

## example: One second in a real cluster

Here is the rest of our test. This is the log of the replica, a bit shortened:

```text
00:48:57.546   FAIL message received
00:48:57.552   Start of election delayed for 673 milliseconds (rank #0)
00:48:58.254   Starting a failover election for epoch 8.
00:48:58.256   Failover election won: I'm the new master.
```

The vote itself took 2 milliseconds. And this is what our program saw:

| Time since the crash | What the program got |
|---|---|
| 0 to 6.9 s | Errors for the keys of B. All other keys worked |
| 6.9 to 7.7 s | Errors for **all** keys: `CLUSTERDOWN` |
| from 7.7 s | Everything works again |

Why did all keys stop for 0.8 seconds? Because then it was official that some slots had no server. Normally, the whole cluster stops in this case. The next lesson shows the setting for that.

## visual: Who is first?

Every primary has two replicas here. The first one, `A1`, is slow on purpose.

:::lab partition election

1. Press "1 second later" four times. Compare the changes of `A1` and `A2`. Then press "Stop A" and "10 seconds later".
2. Read the list at the bottom. How long did each replica want to wait? Who won?
3. Press "Start A" and "1 second later". What is A now?
4. Press "Reset". Press "Stop A" **and** "Stop B", and then "10 seconds later". Why does nobody win?

:::reveal What you should see
1. `A1` has none of the 3 changes, and `A2` has all of them.
2. `A1` wanted to wait a full second longer, because `A2` has more. So `A2` asked first and won with 2 of 3 votes.
3. A replica of `A2`. It throws away the change that `A2` never got.
4. Only C is left, and that is one vote of three. All replicas are fine, but nobody may choose them.
:::

## application: A failover without an accident

Say you want to update the computer of a primary. Then you don't have to wait for a crash. Go to its **replica** and type:

```redis
CLUSTER FAILOVER
```

The primary lets its clients wait for a moment. The replica gets the last changes, and then they swap jobs. **No change is lost.** In our test it took a few milliseconds, and a program that made changes all the time got no error.

So a safe update of a whole cluster goes like this: first update all replicas. Then swap each primary with its replica. Then update the old primaries.

:::note setting
A replica far away, only for emergencies? Give it `cluster-replica-no-failover yes`. Then it never takes over by itself. You can still tell it to do it by hand.
:::

:::note trap
A replica that lost its primary long ago has old data. So it doesn't ask for votes at all. With the normal settings, the limit is about 3 minutes. `cluster-replica-validity-factor 0` turns this limit off: then the cluster always finds somebody, but maybe with very old data.
:::

## internals: When a primary says no

This part is for people who like to read code. You don't need it for the questions.

A primary votes in `clusterSendFailoverAuthIfNeeded()`. It stays silent in these cases:

- It has already voted in this round.
- It doesn't think itself that the old primary is down. So a replica with a broken cable can't push out a healthy primary.
- It has voted for another replica of the same primary a short time ago.
- Somebody with a higher number already has one of the slots.

It writes its vote into `nodes.conf` before it sends it. So even after a restart it can't vote twice.

If a replica doesn't get enough votes, it tries again after four times the waiting time. With 15 seconds, that's a full minute.

## check: Check yourself

:::quiz
? A primary has two replicas. X has more data than Y. What does Y do?
- [ ] It never asks for votes
- [x] It waits about one second longer than X
- [ ] It sends its data to X
> If X can't do it, Y still asks.
? A cluster has three primaries, and two of them stop at the same moment. Their replicas are fine. Can they take over?
- [ ] Yes, each has a replica
- [x] No, only one vote of three is left
- [ ] Only one of the two
> Two votes are needed. The primaries that are down still count in the total.
? You want to update the computer of a primary, and no change may get lost. What do you do?
- [ ] Stop the primary and wait
- [ ] Type CLUSTER FAILOVER on the primary
- [x] Type CLUSTER FAILOVER on its replica
> The replica gets the last changes first, and then they swap jobs.
:::

## challenge: How long is the wait?

:::challenge replica-delay

## next: When nobody may vote

A failover needs a majority. What does the cluster do if there is none? And in which rooms should your servers stand, so that this rarely happens?

## refs
- src: cluster_legacy.c clusterHandleSlaveFailover | Wait, then ask
- src: cluster_legacy.c clusterGetSlaveRank | How many have more data
- src: cluster_legacy.c clusterSendFailoverAuthIfNeeded | When a primary votes
- src: cluster_legacy.c clusterFailoverReplaceYourMaster | Taking the slots
- src: redis.conf cluster-replica-validity-factor | How old the data may be
- doc: https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/ | How a replica is chosen
- doc: https://redis.io/docs/latest/commands/cluster-failover/ | CLUSTER FAILOVER
