---
title: Is it really down?
minutes: 11
summary: One Sentinel that gets no answer only has a suspicion. When enough of them have the same suspicion, the primary counts as down. That number is the quorum. A short waiting time makes a failover quick, but it also causes false alarms.
versions: The same in every version.
objectives:
- Tell the opinion of one Sentinel from the decision of several
- Explain how the Sentinels find each other
- Choose the waiting time and the quorum
concepts:
- Sentinel
- Quorum
- Subjectively down
- Objectively down
- Pub/Sub
---
## problem: Dead, or can I just not see it?

You call a friend. Nobody answers. Is something wrong, or has your own phone no signal?

You can't know. But if two other friends try too, and they don't get an answer either, you begin to worry.

A Sentinel has the same problem. A broken server and a broken cable look the same to it.

## concept: First an opinion, then a decision

- **[[Subjectively down]]**, in the log `+sdown`: one Sentinel got no good answer for longer than `down-after-milliseconds`. This is its private opinion. The normal value is 30 seconds.
- **[[Objectively down]]**, in the log `+odown`: enough Sentinels have this opinion. Now they may act.

How many are enough? This number is the **[[quorum]]**. It is the last number in this line:

```text
sentinel monitor shop 10.0.0.1 6379 2
```

Only a primary can be "objectively down". If a replica or another Sentinel is quiet, each Sentinel just notes it for itself.

## example: What the log says

We ran three Sentinels with Redis 7.0.15 and stopped the primary with `kill -9`. The waiting time was 5 seconds. This is the log of one Sentinel, a bit shortened:

```text
00:37:54.21                      we stop the primary
00:37:59.298 # +sdown  master shop 127.0.0.1 7311
00:37:59.351 # +odown  master shop 127.0.0.1 7311 #quorum 2/2
00:37:59.351 # +try-failover master shop 127.0.0.1 7311
```

So it took 5.1 seconds until the first opinion. After that, only 0.05 seconds passed until two agreed.

The other two Sentinels wrote `+sdown` at 59.277 and 59.361. They all ask at slightly different moments.

## visual: From one opinion to a decision

:::lab sentinel

1. Press "Stop R1" and then "1 second later" six times. Which Sentinel says `+sdown` first? How many opinions did `+odown` need?
2. Press "Reset". Cut off computer 3 instead, and press "10 seconds later". What does S3 think? Why does nothing happen?
3. Press "Reset". Set the quorum to 3, press "Stop S3" and "Stop R1", and then "10 seconds later" twice.

:::reveal What you should see
1. They don't notice it at the same moment. Two opinions are enough, because the quorum is 2.
2. S3 thinks that R1 is down. But the other two still get answers, so S3 stays alone with its opinion.
3. The two others have their opinion, but three are needed. So there is never a failover. A quorum that is too high is dangerous too.
:::

## concept: What counts as an answer?

A Sentinel sends `PING` once in a second. It accepts three answers:

- `PONG`: everything is fine.
- `LOADING`: the server is reading its data after a start. It's busy, but alive.
- `MASTERDOWN`: a replica says that it has lost its primary. The replica itself is alive.

Everything else counts as silence. Also a server that is stuck in a slow command looks dead, because it can't answer.

## concept: How they find each other

You only wrote down the primary. How do they know the rest?

- **The replicas:** the primary lists them in its answer to `INFO`. A Sentinel asks for it every 10 seconds.
- **The other Sentinels:** every 2 seconds, each one sends a message to a channel on the servers that it watches: "I'm here, my address is this, and I think the primary is that one." The channel is called `__sentinel__:hello`, and all of them listen to it.

It's like a notice board in a village. Everybody hangs up a note, and everybody reads it.

## application: Choose the waiting time

| `down-after-milliseconds` | Good | Bad |
|---|---|---|
| 1 to 2 seconds | Very quick failover | One slow command looks like a crash |
| 5 to 10 seconds | Good for many shops | |
| 30 seconds, the normal value | Almost no false alarms | Half a minute without a primary |

Look first how long your server is really silent sometimes. Slow commands, a fork for a snapshot or a busy computer are the usual reasons. [LATENCY DOCTOR](/learn/perf-monitor) shows the longest pauses. Take a value that is clearly longer.

A false alarm isn't harmless: a failover can lose the last changes.

**And the quorum?** For three Sentinels take 2, and for five take 3. A smaller quorum reacts to the troubles of a few. A bigger one can block everything when some Sentinels are missing.

:::note trap
A Sentinel also watches its own clock. If its timer stops for more than 2 seconds, it doesn't trust itself any more. For 30 seconds it only watches and does nothing. This is called TILT. So don't let Sentinels run on a computer that is always overloaded.
:::

## internals: Ask the others

This part is for people who like to read code. You don't need it for the questions.

- `sentinelCheckSubjectivelyDown()` in `sentinel.c` compares the age of the last unanswered `PING` with your limit.
- `sentinelAskMasterStateToOtherSentinels()` asks the others once in a second: `SENTINEL IS-MASTER-DOWN-BY-ADDR`.
- `sentinelCheckObjectivelyDown()` counts the answers. An answer that is older than 5 seconds no longer counts.
- `sentinelProcessHelloMessage()` reads the notes from the channel.

## check: Check yourself

:::quiz
? There are five Sentinels, and the quorum is 3. One of them has a broken cable. What does it do?
- [ ] It starts a failover
- [x] It thinks that the primary is down, and nothing more happens
- [ ] It stops itself
> The other four still get answers. So nobody agrees with it.
? A primary starts again and needs a minute to load its data. It answers LOADING. The limit is 5 seconds. Is it down?
- [x] No, LOADING counts as an answer
- [ ] Yes, after 5 seconds
- [ ] Only if two Sentinels say so
> The server is alive. It's just busy.
? How does a new Sentinel find the others?
- [ ] You write their addresses into its file
- [ ] It asks all addresses in the network
- [x] They all send messages to a channel on the servers that they watch
> That's the channel __sentinel__:hello.
:::

## challenge: Opinion or decision?

:::challenge down-or-not

## next: Who may act?

Now two Sentinels agree. If both promoted a replica, there would be two primaries. So first they have to choose one of themselves.

## refs
- src: sentinel.c sentinelCheckSubjectivelyDown | One opinion
- src: sentinel.c sentinelCheckObjectivelyDown | Counts up to the quorum
- src: sentinel.c sentinelPingReplyCallback | Which answers count
- src: sentinel.c sentinelProcessHelloMessage | Finds other Sentinels
- src: sentinel.c sentinelCheckTiltCondition | When it doesn't trust itself
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/ | High availability with Sentinel
