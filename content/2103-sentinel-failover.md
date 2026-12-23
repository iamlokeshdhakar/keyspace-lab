---
title: Vote, and choose a new primary
minutes: 12
summary: Before anybody acts, the Sentinels vote for a leader. It needs more than half of all votes. The leader chooses the best replica, makes it the primary, moves the others, and tells everybody. In our test the shop could write again 6.3 seconds after the first error.
versions: The same in Redis 7 and 8.
objectives:
- Explain the difference between quorum and majority
- Say which replica is chosen
- Read a failover in the log
concepts:
- Quorum
- Majority
- Epoch
- Failover
- Promote
- Offset
---
## problem: Three helpers, one patient

Three Sentinels agree: the primary is down. If all three start to help, they may choose different replicas. Then there are two or three primaries.

So first they need a leader, and only for this one failover.

## concept: One vote in each round

It works like a vote in a club:

1. A Sentinel that sees "down" opens a new round. The number of the round is called an **[[epoch]]**. It asks the others: "Will you vote for me in round 1?"
2. Everybody has one vote in each round, and gives it to whoever asks first.
3. Whoever has **more than half** of all votes is the leader. It also needs at least as many as the quorum.

Two can't both have more than half in the same round. That is the whole trick.

**Quorum and majority are two different things:**

| | Decides | With 5 Sentinels and a quorum of 2 |
|---|---|---|
| Quorum | Is the primary down? | 2 are enough |
| Majority | Who may act? | 3 are needed, always |

If nobody gets enough votes, the round ends without a leader. After a while there is a new round.

## example: A real failover

This is the test from the last lesson again. A program made changes all the time, and we stopped the primary:

| Time | What happens | In the log |
|---|---|---|
| 0.0 s | We stop the primary. The program gets errors | |
| 5.1 s | The first Sentinel thinks it is down | `+sdown` |
| 5.1 s | Two agree, and the vote begins | `+odown`, `+try-failover` |
| 5.2 s | One has three votes | `+elected-leader` |
| 5.3 s | It chooses a replica and sends `REPLICAOF NO ONE` | `+selected-slave` |
| 6.3 s | The replica says that it is a primary | `+promoted-slave` |
| 6.3 s | The program writes again | |
| 7.4 s | The other replica copies the new primary, too | `+switch-master` |

So 5 of 6.3 seconds were waiting. Agreeing, voting and choosing took only a moment.

Together with `REPLICAOF NO ONE`, the leader cuts off all clients of the chosen replica. That's on purpose: a program that has lost its connection asks again where the primary is.

## visual: Follow the vote

:::lab sentinel

1. Press "Stop R1" and then "10 seconds later". Read the list from the bottom: who voted for whom?
2. Press "Reset". Set the priority of R3 to 10, and do the same. Who wins now?
3. Press "Reset". Choose 5 Sentinels and a quorum of 2. Stop S3, S4 and S5, and then R1. Press "10 seconds later" twice.
4. Press "Reset". Set the priority of R2 and of R3 to 0, and stop R1.

:::reveal What you should see
1. All vote for the same one, because it asked first. R2 wins, because it has the most data.
2. R3. A lower number goes first, even if this replica has less data.
3. The two that are left agree that R1 is down. But for a leader they need 3 votes. So nobody may act.
4. Nobody can take over. Priority 0 means "never me".
:::

## concept: Which replica is the best?

The leader first sorts out replicas that are down or were away for too long. Then it compares:

1. **The lowest `replica-priority`.** The normal value is 100. Give a stronger computer a lower number.
2. **The highest [[offset]],** so the one with the most data.
3. **The smallest ID.** This is just a coin toss, so that there is always a winner.

Be careful with the first rule: a replica with a low number wins even if another one has more data. Use the number only if you have a good reason. The value 0 means that this replica never becomes the primary. That's good for a small computer that only makes backups.

## application: Practise it

`SENTINEL FAILOVER shop` starts a failover at once, without a vote. It's the best way to try out your setup:

- Do your programs find the new primary?
- How long are there errors?
- Does an alarm come?

Do this in a quiet hour, and again after every big change. A failover that nobody has ever tried is only a hope.

You can also use it for repairs: move the primary away, update the computer, and move it back.

:::note trap
If a vote fails, the next try comes only after twice the `failover-timeout`. The normal value is 3 minutes, so that's 6 minutes of waiting. So check with `SENTINEL CKQUORUM shop` that enough Sentinels are running, before you need them.
:::

## internals: What the leader sends

This part is for people who like to read code. You don't need it for the questions.

- `sentinelVoteLeader()` gives the vote, and `sentinelGetLeader()` counts them.
- `sentinelSelectSlave()` sorts out the bad ones, and `compareSlavesForPromotion()` compares the rest.
- `sentinelSendSlaveOf()` sends the replica one transaction: `SLAVEOF NO ONE`, `CONFIG REWRITE` and `CLIENT KILL`. The last one cuts all clients off on purpose, so that they ask again where the primary is.
- The leader waits until `INFO` shows the new role. Then the number of the round becomes the version of this decision. The higher version always wins, everywhere.
- The other replicas are moved one after another. `parallel-syncs` says how many at a time, and it is normally 1.

## check: Check yourself

:::quiz
? Five Sentinels, quorum 2. Only two of them can be reached, and both think the primary is down. What happens?
- [ ] One of them promotes a replica
- [x] They agree that it is down, but nobody becomes the leader
- [ ] They wait for the quorum
> A leader needs 3 of 5 votes. The quorum only decides whether the vote begins.
? Replica X has priority 100 and 900 changes. Replica Y has priority 50 and 700. Who is chosen?
- [ ] X, it has more data
- [x] Y, the lower number goes first
- [ ] The one that answers first
> The data only counts if the priorities are equal.
? Why does the leader cut off all clients of the chosen replica?
- [ ] To free memory
- [ ] Because a primary has no clients
- [x] So that they ask again where the primary is
> A program with an old connection might not notice that something has changed.
:::

## challenge: Put the failover in order

:::challenge sentinel-steps

## next: How do the programs know?

There is a new primary at a new address. The next lesson shows how your programs find it.

## refs
- src: sentinel.c sentinelVoteLeader | One vote in each round
- src: sentinel.c sentinelGetLeader | Majority and quorum
- src: sentinel.c sentinelStartFailoverIfNeeded | When a new try may start
- src: sentinel.c compareSlavesForPromotion | Priority, offset, ID
- src: sentinel.c sentinelSelectSlave | Who can't be chosen
- src: sentinel.c sentinelSendSlaveOf | The message to the replica
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/sentinel/ | High availability with Sentinel
