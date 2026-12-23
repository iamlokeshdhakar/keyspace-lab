---
title: Which server is down?
minutes: 10
summary: In a cluster there is no Sentinel. The servers watch each other. A server that gets no answer has only a suspicion. When more than half of the primaries have the same suspicion, the server is officially down. With the normal settings this takes 15 seconds or a bit more.
versions: The same in Redis 7 and 8.
objectives:
- Tell a suspicion (PFAIL) from a decision (FAIL)
- Say how long a cluster needs until it notices a broken server
- Choose cluster-node-timeout
concepts:
- Cluster
- Gossip
- Primary
- Majority
- PFAIL
- FAIL
---
## problem: Sixty opinions

Server C doesn't answer server A any more. Maybe C is broken. Or maybe only the cable between these two is bad, and the other 58 servers still talk to C.

If A acted alone, one loose cable could cost you a healthy primary. So the servers have to agree first. And there is no Sentinel that could decide it for them.

## concept: Suspicion and decision

It works like with [the Sentinels](/learn/sentinel-down), but with other names:

- **[[PFAIL]]**, "possible failure": "C hasn't answered *me* for longer than `cluster-node-timeout`." This is private. Nothing changes for the clients yet.
- **[[FAIL]]**: more than half of all primaries with slots say the same. Now it's official.

How does a server hear what the others think? You know it already: by [gossip](/learn/cluster-bus). Each normal message also names the servers that the sender can't reach.

Whoever counts enough voices first tells everybody at once. Nobody else has to count again.

**Only primaries count.** Replicas may have a suspicion too, but they have no vote.

## example: From the log of a real cluster

We ran six servers with Redis 7.0.15 and a waiting time of 5 seconds. Then we stopped a primary:

```text
00:48:50.681   we stop server B
00:48:57.546   Marking node 2145177... as failing (quorum reached).
00:48:57.546   Cluster state changed: fail
```

It took 6.9 seconds, not 5. Why? The clock starts only with the first `PING` that gets no answer. And a healthy server is asked only now and then, at the latest after half of the waiting time.

| `cluster-node-timeout` | Until the first suspicion |
|---|---|
| 15 seconds, the normal value | About 15 to 22 seconds |
| 5 seconds | About 5 to 7.5 seconds |

## visual: Watch a suspicion spread

Six primaries know each other. Each row is what one server thinks about the others.

:::lab gossip pfail

1. Press "5 seconds later". Then press "Stop N3", and "1 second later" again and again. When does the first question mark appear in the column N3?
2. Go on until the column shows an X. How did it change?
3. Press "Reset". Stop N3, N4 and N5, one after another. Press "5 seconds later" six times. Why does N3 never get an X?

:::reveal What you should see
1. After about 12 seconds. The waiting time is 10 seconds here, and the last `PING` before it was a moment later.
2. All rows change at once. N1 counted 4 of 6 and told everybody.
3. Three servers are left, and all three suspect N3. But more than half of six is four. So there is never a decision.
:::

## application: Choose the waiting time

A shorter time means a quicker repair. But it has a price:

- **More false alarms.** If a [slow command](/learn/loop-head-of-line) blocks a primary for longer than this time, it looks dead.
- **More messages,** because each server is asked at least once in half of this time.

First remove the slow commands, and then make the time shorter. Many people use 5 seconds. Less than that is rarely a good idea.

**Reading the answer of `CLUSTER NODES`:** `fail?` with a question mark is a suspicion, and `fail` is official. If one server shows `fail?` and the others don't, look at the network between these two. So always ask more than one server.

## internals: Where it happens

This part is for people who like to read code. You don't need it for the questions.

- `clusterCron()` compares how long a `PING` has been open with your limit. After half of the time, it also builds a new connection, in case only the old one was broken.
- `markNodeAsFailingIfNeeded()` counts the voices. It needs half of the primaries plus one.
- A report that is older than twice the waiting time no longer counts.
- `clearNodeFailureIfNeeded()` takes a FAIL back. For a primary with slots, this happens only after twice the waiting time, and only if nobody has taken its slots.

## check: Check yourself

:::quiz
? A cluster has 5 primaries. A suspects C, and hears that B suspects C too. Nobody else does. Is C officially down?
- [ ] Yes, two servers agree
- [x] No, three of five are needed
- [ ] Yes, if C has a replica
> More than half of five is three.
? Four replicas can't reach C, but all primaries can. What happens?
- [ ] C is officially down
- [x] Nothing, only primaries count
- [ ] The replicas choose a new primary
> Replicas have no vote in this question.
? The waiting time is 15 seconds. You see the failover only after 20. Is something wrong?
- [x] No, the clock starts with the first PING that gets no answer
- [ ] Yes, it must be exactly 15
- [ ] Yes, a replica is too slow
> A healthy server isn't asked every moment. So some seconds can pass before the clock starts.
:::

## challenge: Suspicion or decision?

:::challenge pfail-or-fail

## next: Who takes over?

Now it's official: B is down, and its slots have no server. Its replica is ready. But it has to ask first.

## refs
- src: cluster_legacy.c clusterCron | Who has been quiet for too long
- src: cluster_legacy.c markNodeAsFailingIfNeeded | From a suspicion to a decision
- src: cluster_legacy.c clearNodeFailureIfNeeded | Taking it back
- src: redis.conf cluster-node-timeout | 15 seconds
- doc: https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/ | How failures are noticed
- doc: https://redis.io/docs/latest/commands/cluster-count-failure-reports/ | CLUSTER COUNT-FAILURE-REPORTS
