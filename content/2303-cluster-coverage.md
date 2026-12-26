---
title: When does a cluster stop answering?
minutes: 11
summary: Each server asks itself two questions. Can I reach more than half of the primaries? And does every slot have a server? If one answer is no, it answers CLUSTERDOWN. The second question can be turned off with a setting. Put your servers into three different rooms, and one power cut is no problem.
versions: The same in Redis 7 and 8.
objectives:
- Predict whether a cluster goes on after some servers stop
- Put primaries and replicas into the right rooms
- Decide about cluster-require-full-coverage
concepts:
- Cluster
- Majority
- Hash slot
- Primary
- Replica
---
## problem: The same accident, two results

Two shops have six servers each. In both shops, one room loses its power.

In the first shop, everything stops, although three healthy servers are left. In the second shop, there are errors for a few seconds, and then all is well again.

The difference isn't luck. It's **where the servers stand.**

## concept: Two questions

Every server decides for itself whether the cluster is fine. It asks:

1. **Can I reach a majority?** So more than half of all primaries with slots.
2. **Does every slot have a server?** So no slot belongs to a primary that is officially down.

If one answer is no, it refuses every command with a key:

```text
(error) CLUSTERDOWN The cluster is down
```

**The first question can't be turned off.** Imagine a ship that breaks into two parts. If both parts went on with their own captain, you would have two ships with the same name. So the smaller part has to stop.

**The second one is your choice.** With `cluster-require-full-coverage no`, the slots that still have a server go on working.

## example: How many may stop?

| Primaries | Majority | So many may stop at the same moment |
|---|---|---|
| 3 | 2 | 1 |
| 4 | 3 | 1 |
| 5 | 3 | 2 |
| 6 | 4 | 2 |

Four primaries are no safer than three. They only have more room.

"At the same moment" is important. If one stops and its replica takes over, the count is complete again. Then the next one may stop.

And ten replicas don't help here, because replicas don't vote.

Here is an example with six servers. When a primary **and** its replica were gone, every key got `CLUSTERDOWN`. After we set `cluster-require-full-coverage no` on the servers, two of our three test keys worked again.

## visual: Three rooms

This lab begins with a mistake: every replica stands in the same room as its primary.

:::lab partition coverage

1. Press "Stop room 2" and "10 seconds later". Two of three primaries are still there. Why does the cluster stop?
2. Remove the tick at "Stop everything if a slot has no server", and press "1 second later". What works again?
3. Press "Reset". Set the tick again, and choose "In another room". Do step 1 again.
4. Set "Number of primaries" to 4, and press "Stop room 1" and "10 seconds later". Then try the same with 5.

:::reveal What you should see
1. B and B1 were both in this room. So the slots of B have no server.
2. The slots of A and C. Only the keys of B can't be reached.
3. B1 stands in another room and takes over. After about 6 seconds, everything works again.
4. With 4, the cluster stops: A and D stood in this room, and two of four are no majority. With 5, three are left, and that's enough.
:::

## application: Where to put your servers

- **Three rooms.** With only two, one of them has at least half of the primaries. If you lose that one, the cluster stops. Cloud providers call such a room a zone.
- **Each replica in another room than its primary.** `redis-cli --cluster create` only looks at the addresses. It doesn't know your rooms. So check it yourself.
- **Look again after a failover.** Now two primaries may stand in the same room. `CLUSTER FAILOVER` brings them back.
- **One spare replica.** If a primary has lost its only replica, the cluster can give it one from a primary that has two. This happens by itself.

**Stop everything, or go on with a part?**

| | `yes`, the normal value | `no` |
|---|---|---|
| A slot has no server | Everything stops | Only its keys give errors |
| Good for | Data that belongs together | Caches, or users who have nothing to do with each other |
| Danger | A small loss becomes a big one | Your program must live with a part of the answers |

## internals: The function that decides

This part is for people who like to read code. You don't need it for the questions.

`clusterUpdateState()` runs whenever something has changed. For the majority, it also leaves out primaries that it only suspects. So a server that is cut off stops as soon as it suspects the others. That's about one `cluster-node-timeout` after the cut.

After that it doesn't start again at once. When it can reach the others again, it waits up to 5 seconds. In this time it hears whether somebody has taken its slots.

`clusterHandleSlaveMigration()` moves a spare replica to a primary without one.

## check: Check yourself

:::quiz
? Three primaries stand in room 1, room 1 and room 2. Each has a replica in the other room. Room 1 loses its power. What happens?
- [ ] The two replicas in room 2 take over
- [x] The cluster stops, one of three is no majority
- [ ] Only the slots of room 1 stop
> The replicas are fine, but nobody may vote for them. A third room would have helped.
? In the same case, would a second replica for each primary help?
- [x] No, replicas don't vote
- [ ] Yes, more servers are left
- [ ] Yes, replicas vote if primaries are missing
> What counts is the number of primaries, and where they stand.
? Your cluster is only a cache. A primary and its replica are both gone. What do you want?
- [ ] cluster-require-full-coverage yes
- [x] cluster-require-full-coverage no
- [ ] It makes no difference
> The other keys go on working. For the missing ones, the program asks the database.
:::

## challenge: Who still answers?

:::challenge who-still-serves

## next: What else can go wrong?

A cluster can do a lot. The last lesson of this module is about what it doesn't promise, and when you should not use one.

## refs
- src: cluster_legacy.c clusterUpdateState | The two questions
- src: cluster_legacy.c clusterHandleSlaveMigration | A spare replica moves
- src: redis.conf cluster-require-full-coverage | The normal value is yes
- src: redis.conf cluster-migration-barrier | How many replicas must stay
- doc: https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/ | Availability
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/ | Create and test a cluster
