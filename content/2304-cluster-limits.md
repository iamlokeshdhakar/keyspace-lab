---
title: What a cluster doesn't promise
minutes: 10
summary: A cluster can lose changes that already got an OK, most of all when the network breaks in two. It also makes some commands impossible, and it needs more care than one server. Use it when one server is too small, and not just to be safe.
versions: The same in every version.
objectives:
- Say which changes can get lost, and for how long
- Name the commands and habits that don't work in a cluster
- Choose between one server, Sentinel and a cluster
concepts:
- Cluster
- Sentinel
- Confirmed change
- Hash tag
- Failover
---
## problem: "We have a cluster, so nothing can happen"

A team moves to a cluster with six servers. "Now we are safe," they say. A month later a room loses its connection for ten minutes. When it's back, a few orders are missing. Each of them had got an `OK`.

The cluster did nothing wrong. It never promised to keep them.

## concept: Two ways to lose a change

**1. The primary breaks before the copy has arrived.** The client gets its `OK` first, and only then does the change travel to the replica. Normally less than a millisecond lies between the two. This is the same as in [normal replication](/learn/replication-lag).

**2. The network breaks in two.** A primary is on the smaller side, together with a few programs. It doesn't know yet that it is alone, so it goes on accepting changes. After `cluster-node-timeout` it stops. Meanwhile, the other side has chosen its replica.

Imagine a shop whose phone line is cut. It goes on taking orders. But the head office has already given its customers to another shop, and these orders are never delivered.

So the second way can cost you up to about `cluster-node-timeout` of changes on this side. That's 15 seconds with the normal setting.

## example: Count the loss

A shop makes 300 changes in a second, and they are shared equally between three primaries. So each primary gets 100. One of them is cut off, together with a tenth of the web servers.

```text
100 changes in a second for this primary
x 0.1  (a tenth of the web servers is on its side)
= 10 changes in a second
x 15 seconds until it stops
= about 150 lost changes
```

With a waiting time of 5 seconds, it would be about 50.

## visual: Cut the network

:::lab partition partition

1. Press "1 second later" three times. Then press "Cut off room 1" and "10 seconds later". Both sides now have their own line. Which one answers?
2. Look at "OK, but lost". How many changes are lost? Compare it with the time until "down".
3. Press "Repair the network" and "1 second later". What does A do?
4. Press "Reset". Set the time until "down" to 2 s, and do step 1 again.

:::reveal What you should see
1. Only the connected side, with two of three primaries. The other side has one, and it has stopped.
2. 6. For about 5 seconds, A didn't know that it was alone, and it accepted one change in a second.
3. It hears that `A1` has its slots now. It becomes a replica and throws the 6 changes away.
4. Fewer are lost, about 3.
:::

## application: What else is different

| You want to | In a cluster |
|---|---|
| Use several keys in one command or transaction | Only with the same [hash tag](/learn/cluster-slots) |
| Rename a key | Only if both names are in the same slot |
| Go through all keys with `SCAN` | One primary after another |
| Use database 1 or 2 | Not possible, there is only 0 |
| Make a [backup](/learn/persistence-backups) | Of every primary, and they aren't from exactly the same moment |
| Share one very big or very busy key | Not possible. One key lives on one server |

**So do you need a cluster?**

- **One server with a replica and [Sentinel](/learn/sentinel-basics):** your data fits into one computer, and one main thread is enough. This is right for most programs.
- **A cluster:** the data is too big, or there are too many changes for one server.
- **A ready-made service:** you don't want to do any of this yourself.

A cluster needs at least six servers and a program that knows about slots. So choose it because you need the room or the speed.

## application: Lose less

- **`WAIT 1 100`** after an important change waits until a replica has it. This makes a loss much less likely, but [not impossible](/learn/replication-wait).
- **`min-replicas-to-write 1`** works in a cluster too. A primary that is alone then stops sooner.
- **Keep the most important data in a database** that waits for several servers, and use Redis beside it.

## internals: Why not simply wait for all?

This part is for people who like to read code. You don't need it for the questions.

Redis could wait for the replicas before it says `OK`. Then every change would need a trip through the network, and one slow replica would slow down everything. Redis has chosen speed. The official text on clusters says it openly, under "write safety".

In `replication.c`, the change goes into the buffer of the replicas with `replicationFeedSlaves()`. The answer to the client doesn't wait for that.

## check: Check yourself

:::quiz
? A primary is cut off from the others, together with one web server. cluster-node-timeout is 15 seconds. For how long does it still accept changes?
- [ ] Not at all
- [x] For about 15 seconds
- [ ] Until somebody repairs the network
> Then it suspects the others and stops. If its replica has taken over, these changes are lost.
? Your data has 5 GB, and there are 10,000 commands in a second. You want it to go on when a server breaks. What fits best?
- [x] One primary with replicas and Sentinel
- [ ] A cluster with six servers
- [ ] A cluster with 12 servers
> One server is big enough. You need a second one for safety, not for room.
? Which of these does a cluster make possible?
- [ ] One key that is shared between two servers
- [x] More data than fits into one server
- [ ] A transaction over all keys
> Each key still lives on exactly one primary, and a transaction needs one slot.
:::

## challenge: Do you need a cluster?

:::challenge need-cluster

## next: How big should it be?

Now you know how a cluster lives, and when it stops. The next module is about growing: when is one server too small, and what do you do first?

## refs
- src: replication.c replicationFeedSlaves | The copy leaves after the change
- src: cluster_legacy.c clusterUpdateState | When a primary that is alone stops
- src: redis.conf cluster-node-timeout | The length of the danger
- doc: https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/ | Write safety, and what isn't possible
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/ | What a cluster can and can't do
