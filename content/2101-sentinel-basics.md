---
title: Why you need Sentinel
minutes: 10
summary: A replica can take over when the primary breaks, but somebody has to notice that and give the command. Sentinel does this day and night. You run at least three of them on different computers. They watch the primary, agree when it is gone, promote a replica, and tell your programs the new address.
versions: The same in Redis 7 and 8. Many answers still say master and slave for primary and replica.
objectives:
- Name the four jobs of Sentinel
- Write the settings for three Sentinels
- Say why one or two Sentinels are not enough
concepts:
- Sentinel
- Primary
- Replica
- Failover
- Majority
---
## problem: The replica was ready, but nobody was awake

03:00 at night. The primary breaks. The replica has all the data, and it could take over at once. It only needs one command: `REPLICAOF NO ONE`.

But nobody is there to type it. The shop is closed until 7 in the morning.

You could write a small script that watches the primary. But what if the script's own network breaks? Then it promotes a replica although the primary is fine. Now you have two primaries.

## concept: Four jobs

**[[Sentinel]]** is a program that comes with Redis. It holds no data. It has four jobs:

1. **Watch.** It asks the primary and the replicas once in a second: "Are you there?"
2. **Tell.** It writes down what it sees, and it can call a script of yours, for example to send a message.
3. **Repair.** If the primary is gone, it promotes a replica. This is the [[failover]].
4. **Give directions.** Programs ask it: "Where is the primary now?"

You always run several of them. Think of a referee team in sport. If only one saw the ball, it could be a mistake. If two of three saw it, the goal counts.

## example: Three Sentinels for one shop

Each Sentinel needs a small file with settings. Here is a complete one:

```text
port 26379
sentinel monitor shop 10.0.0.1 6379 2
sentinel down-after-milliseconds shop 5000
sentinel failover-timeout shop 60000
```

| Line | What it means |
|---|---|
| `port 26379` | The usual port for a Sentinel |
| `sentinel monitor shop 10.0.0.1 6379 2` | Watch this primary, and call it `shop`. At least 2 Sentinels have to agree that it is down |
| `down-after-milliseconds shop 5000` | After 5 seconds without an answer, I think it is down. The normal value is 30 seconds |
| `failover-timeout shop 60000` | How long a failover may take, and how long to wait before the next try |

You start it like this:

```bash
redis-server /etc/redis/sentinel.conf --sentinel
```

You name only the primary. A Sentinel finds the replicas and the other Sentinels by itself. In an example with three Sentinels, a few seconds after the start, all three knew each other.

```text
> SENTINEL CKQUORUM shop
OK 3 usable Sentinels. Quorum and failover authorization can be reached
```

This command tells you whether a failover would be possible right now. Use it after every change.

## visual: Watch them work

Three computers. On each one there is a Redis server (R) and a Sentinel (S).

:::lab sentinel

1. Press "1 second later" three times. The program makes changes, and the replicas copy them.
2. Press "Stop R1". Press "1 second later" until another server is the primary. How long did it take?
3. Look at the two programs at the bottom. Where do they write now?
4. Press "Start R1" and "10 seconds later". What is R1 now?

:::reveal What you should see
1. Everything is fine.
2. About 7 seconds. The Sentinels wait 5 seconds until they are sure. The rest is quick.
3. Both write to `R2`. They asked a Sentinel for the new address.
4. A replica of `R2`. It doesn't get its old job back.
:::

## concept: Why three?

A decision needs a [[majority]], so more than half of all Sentinels.

| Sentinels | Majority | How many may break? |
|---|---|---|
| 1 | 1 | None |
| 2 | 2 | None |
| 3 | 2 | One |
| 4 | 3 | One |
| 5 | 3 | Two |

Two are no better than one: if one breaks, the other isn't allowed to act. And four are no better than three. So use 3 or 5.

They have to run on different computers. If all three run on the same one, they all break together.

## application: A good setup

- **Three computers,** each with a Redis server and a Sentinel. This is the smallest setup that makes sense.
- **Or put the Sentinels next to your programs.** They need almost no memory and no processor time.
- **In different rooms or zones,** if your provider offers that. One power cut should never take a majority away.
- **Not together with Redis Cluster.** A cluster [notices broken servers by itself](/learn/cluster-failure-detection).

:::note trap
Sentinels remember the addresses that the servers tell them. In Docker or behind a router, this can be an address that nobody can reach. Then the Sentinels never find each other. Use `sentinel announce-ip` and `replica-announce-ip`, or let the containers use the network of the computer directly.
:::

## internals: It is the same program

This part is for people who like to read code. You don't need it for the questions.

- `redis-sentinel` and `redis-server --sentinel` are the same program. In `sentinel.c`, `initSentinel()` replaces the normal commands by a small list of its own.
- `sentinelTimer()` runs about ten times in a second. It asks, counts, votes and repairs.
- A Sentinel writes what it has learned back into its own file of settings, with `sentinelFlushConfig()`. So it must be allowed to write this file. After a restart, it knows everything again.

## check: Check yourself

:::quiz
? You have two Sentinels. One of the two computers breaks, together with the primary. What happens?
- [ ] The other Sentinel promotes a replica
- [x] Nothing, one of two is no majority
- [ ] The replica promotes itself
> With three Sentinels on three computers, the other two could act.
? What do you have to write into the settings of a Sentinel?
- [ ] The primary, all replicas and all other Sentinels
- [x] Only the primary and a few numbers
- [ ] Nothing, it searches the network
> It asks the primary for the replicas, and it finds the other Sentinels through the primary.
? The old primary is repaired and starts again. What is it now?
- [ ] The primary again
- [ ] A second primary for good
- [x] A replica of the new primary
> The Sentinels tell it whom to copy.
:::

## challenge: How many Sentinels?

:::challenge sentinel-count

## next: Is it really gone?

A Sentinel gets no answer. Is the server broken, or only the cable? The next lesson shows how they make sure.

## refs
- src: sentinel.c initSentinel | A Redis server with other commands
- src: sentinel.c sentinelTimer | The heartbeat of a Sentinel
- src: sentinel.c sentinelFlushConfig | Writes down what it has learned
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/ | High availability with Sentinel
