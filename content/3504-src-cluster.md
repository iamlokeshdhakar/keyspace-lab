---
title: Cluster
minutes: 13
summary: A cluster has no boss. Every server follows a few small rules, and together they agree. You read two of these rules in the code, one for a slot that is moving, and one for a replica that asks for votes.
versions: Redis 8.4 brought a new way to move whole slots at once. The older way, key by key, still works.
objectives:
- Say when a server answers MOVED, ASK or TRYAGAIN
- Follow a failure from the first silence to the new primary
- Explain why the highest number wins
concepts:
- Cluster
- Hash slot
- Redirect
- Epoch
- PFAIL
- Majority
---
## problem: Who decides here?

In a [[cluster]], one primary fails. A few seconds later, one of its replicas has taken over. Not two, and not none.

You search the code for the place where this is decided for the whole cluster. There is none. No server knows everything, and no server is the boss.

## concept: A village without a mayor

A village needs a new baker. There is no mayor. But there are rules that everybody knows. If the bakery is closed and you think that the baker is ill, tell your neighbours. If more than half of the people say so, it is true. Who wants to be the new baker must ask for votes, and everybody has only one vote.

If all follow these rules, there is exactly one new baker.

| File | What is in it |
|---|---|
| `cluster.c` | To which [[slot|Hash slot]] does a key belong, and which server has it? |
| `cluster_legacy.c` | The rules for messages, failures and votes. The name means "old", but this is what runs |
| `cluster_asm.c` | The new way to move slots |

## example: From silence to a new primary

1. **Silence.** Every server sends messages to the others all the time. One doesn't answer for the time of `cluster-node-timeout`.
2. **An opinion.** The server that notices this marks it as [[PFAIL]]: "I think that it is gone."
3. **Tell the neighbours.** The opinion travels with the normal messages.
4. **A decision.** If a [[majority]] of the primaries think the same, the mark becomes `FAIL`. Everybody hears it at once.
5. **A candidate.** A replica of the dead primary waits a little, and then asks for votes. If it has newer data than the other replicas, it waits less.
6. **A winner.** With the votes of more than half of all primaries, it takes over.

## visual: Is this key mine?

Before every command, a server asks: is this slot mine? If not, the client gets a [[redirect]]. The question gets difficult while a slot is moving.

:::lab source get-node-by-query

1. Go through the steps. When does server A answer `ASK`?
2. Why can nobody answer for both keys together?
3. What must a client say before server B helps?

:::reveal What you should see
1. When the slot is moving away and the key has already gone.
2. One key is still on A, and one is already on B. The answer is `TRYAGAIN`. After the move, it works.
3. `ASKING`. Without it, B would say: "This slot isn't mine yet."
:::

`MOVED` and `ASK` are not the same. `MOVED` means "this slot lives there now, remember it". `ASK` means "only this one time, go there".

## visual: Please vote for me

:::lab source cluster-election

1. Go through the steps. Why does the function end after it has asked for votes?
2. The cluster had three primaries, and one is dead. How many votes does the replica need?
3. What happens to the number 8 at the end?

:::reveal What you should see
1. It must not wait, because the server has other clients. It runs again a little later and counts the votes.
2. Two. More than half of three is two, and the dead one counts as well. So both of the others must agree.
3. The new primary keeps it. This number is its [[epoch]] from now on.
:::

## concept: The highest number wins

The old primary comes back after an hour. It still thinks that the slots are its own. Now two servers say: "Slot 500 is mine."

Nobody has to discuss it. Every claim has a number, and the higher one wins. The old primary has 5, and the new one has 8. As soon as the old one hears this, it gives way and becomes a replica.

This is why the numbers may only go up. A clock would not be good enough, because every computer has a slightly different time.

## application: What this means for you

- **Have at least three primaries**, on three different computers. With two, one alone is never more than half.
- **Your client must know `ASK` and `TRYAGAIN`.** Good client libraries follow `ASK` for you. With `TRYAGAIN`, some of them only pass the error on to your program. Then try it again after a short time.
- **Never copy the file `nodes.conf`** from one server to another. It holds the identity of the server. Two servers with the same identity confuse the whole cluster.

## performance: What do the messages cost?

Every message holds a map of the slots of its sender, 2 KB, and news about some other servers. All servers talk to each other. So with twice as many servers, there are about four times as many messages. The documentation recommends at most about 1,000 servers.

The question "is this key mine?" is asked for every command. But it is only one calculation and one look into a table.

## internals: More in the code

This part is for people who like to read code. You don't need it for the questions.

- `clusterCron()` runs ten times a second. It sends the messages and notices the silence.
- `markNodeAsFailingIfNeeded()` counts the opinions and makes `PFAIL` into `FAIL`.
- `clusterSendFailoverAuthIfNeeded()` gives a vote. A primary has one vote for each number. It writes down that it has voted before it sends the vote. Otherwise it could vote twice after a restart.
- `clusterUpdateSlotsConfigWith()` compares the numbers when somebody claims a slot.
- If a replica can't take over, `clusterLogCantFailover()` writes the reason into the log: `Currently unable to failover`.

## check: Check yourself

:::quiz
? A server thinks that slot 7 belongs to B, with the number 12. Now C says that slot 7 is its own, with the number 11. What does the server do?
- [x] Nothing, B keeps the slot
- [ ] It believes C, because this message is newer
- [ ] It asks all others to vote
> Only a higher number changes the owner.
? One server has marked another one as PFAIL. What does this start?
- [ ] A failover, at once
- [x] Nothing yet, it is only one opinion
- [ ] A restart of the cluster
> Only when a majority of the primaries agrees does it become FAIL.
? A client gets ASK. Should it change its map of the slots?
- [ ] Yes, the slot has moved
- [x] No, this is only for this one command
- [ ] Yes, but only for one minute
> The slot is still moving. When it is done, the old server answers MOVED, and then the client changes its map.
:::

## challenge: MOVED, ASK or TRYAGAIN?

:::challenge which-redirect

## next: You can read Redis now

This was the last lesson. You began with `SET` and `GET`, and now you can read the code behind them.

Do you still have a question about Redis? Then take it with you to the source code. Find the small file of the command, open its function, and read the comment above it. You know the way.

## refs
- src: cluster.c getNodeByQuery | MOVED, ASK and TRYAGAIN
- src: cluster_legacy.c clusterCron | Messages and silence
- src: cluster_legacy.c markNodeAsFailingIfNeeded | More than half
- src: cluster_legacy.c clusterHandleSlaveFailover | The replica that wants to win
- src: cluster_legacy.c clusterSendFailoverAuthIfNeeded | The primary that votes
- src: cluster_legacy.c clusterUpdateSlotsConfigWith | The higher number wins
- doc: https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/ | All rules of the cluster
