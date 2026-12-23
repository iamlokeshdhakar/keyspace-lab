---
title: "WAIT and WAITAOF: is it safe?"
minutes: 12
summary: WAIT asks how many replicas have a change in their memory. WAITAOF asks how many have it on their disk. Both make a loss much less likely, but they don't make it impossible, and they never take a change back. Always look at the number in the answer.
versions: WAIT came with Redis 3.0 and WAITAOF with 7.2.
objectives:
- Explain what the answers of WAIT and WAITAOF mean
- Say which changes survive a failover
- Decide when waiting is worth it
concepts:
- Confirmed change
- Replica
- Offset
- Append-only file
- fsync
- Failover
---
## problem: "Paid", and then gone

A shop saves an order and answers "Thank you, paid!". A moment later the primary breaks. The replica that takes over doesn't have the order.

So the team adds one line: after each order, the program asks whether a replica has it. How safe is it now?

## concept: Ask before you say it

```redis
SET order:77 paid
WAIT 1 500
```

`WAIT 1 500` means: wait until at least 1 replica has all my changes, but not longer than 500 milliseconds. The answer is a number: how many replicas have them.

It works like sending an important letter with a receipt. You don't say "done" when you have dropped it in the box. You say it when the receipt comes back.

| Answer to `WAIT 1 500` | What it means |
|---|---|
| `1` or more | At least one replica has the change |
| `0` | No replica has confirmed it in time. The change is still on the primary, and it may arrive a moment later |

**`WAIT` never takes a change back.** It only tells you something. Your program has to look at the number and decide: try again, warn somebody, or go on.

## example: Three servers, tried out

One primary and two replicas, on Redis 7.0.15:

```text
> SET a 1
OK
> WAIT 2 1000
(integer) 2          both have it, after less than 5 ms
> WAIT 3 300
(integer) 2          after 300 ms: there are only two replicas
```

The second `WAIT` shows a trap. If you ask for more replicas than you have, you always wait until the time is over. And with the time `0`, you wait forever.

## visual: Wait, crash, take over

`replica-a` is close to the primary, and `replica-b` is far away. One step is 100 ms.

:::lab replication wait

1. Press "SET, then WAIT 1 1000". Press "100 ms later" until the answer comes. How long did it take?
2. Press "Cut the power of replica-a", then "Crash the primary", then "Let a replica take over". Is the change still there?
3. Press "Reset". Now ask for 2 replicas. How long does it take?
4. Press "Crash the primary" and "Let a replica take over".

:::reveal What you should see
1. After 400 ms: 200 ms there and 200 ms back. `replica-a` is the quicker one.
2. No. Only `replica-a` had it, and it is gone too. `replica-b` had not received it yet. An answer of 1 means one replica, not "safe forever".
3. The answer comes when the time of 1,000 ms is over, and it is 1. `replica-b` needs 600 ms there and 600 ms back.
4. The change survives. `replica-a` has everything and takes over.
:::

## concept: WAITAOF asks for the disk

`WAIT` counts replicas that have the change in **memory**. If the power fails in the whole building, memory is empty everywhere.

`WAITAOF` asks for the disk:

```redis
WAITAOF 1 1 2000
```

- The first number: must the primary have it in its own log on the disk? 0 or 1.
- The second number: how many replicas must have it in their log on the disk?
- The third: how long to wait, in milliseconds.

The answer has two numbers, for example `1` and `1`. This works only for servers with the [[append-only file]] turned on. A replica without a log never counts.

It takes longer. With `appendfsync everysec`, the log goes to the disk about once a second. So you often wait for up to a second or two.

## application: What survives?

A failover chooses the replica with the most data. So:

| What happened | Is the change still there? |
|---|---|
| `WAIT` said 1, and then only the primary broke | Yes |
| `WAIT` said 1, and this replica broke together with the primary | No, unless another one had it too |
| `WAIT` said 1, this replica restarted without a log, then the primary broke | No, it was only in its memory |
| `WAITAOF` said 1 for the replicas, and this replica restarted | Yes, it is on its disk |
| `WAIT` said 0 | You don't know |

- **Use `WAIT`** for a few important changes: orders, invitations, settings.
- **Don't use it for everything.** Each change then waits for a trip to a replica and back.
- **Money:** save it in a database that says "done" only when several servers have it on the disk, and use Redis for the quick copies.

Together with `min-replicas-to-write 1`, the primary refuses changes when no replica is connected. In our test the answer was `NOREPLICAS Not enough good replicas to write.` This stops a primary that is cut off from the others, as you saw in the last lesson.

:::note trap
Inside a transaction or a Lua script, `WAIT` can't wait. It answers at once with the number of the moment, and that is mostly 0 for changes in the same transaction. Send `WAIT` after `EXEC`.
:::

## performance: One question for everybody

If 50 clients wait at the same time, the primary asks each replica only once: "How far are you?" The answer is an [[offset]], and it covers all changes up to there. So many clients can share one trip.

You wait for the slowest replica that you need. With `WAIT 1` it's the quickest one, and with `WAIT 2` the second. If one replica is on another continent, never ask for all of them.

## internals: How far are you?

This part is for people who like to read code. You don't need it for the questions.

- `call()` notes for each client the offset of its last change.
- `waitCommand()` in `replication.c` looks whether enough replicas are that far. If not, the client waits. Before the event loop sleeps, the primary sends `REPLCONF GETACK` to all replicas.
- `replicationSendAck()` on the replica answers with its offset. If its log is on, it also sends how far the log is on the disk. That part is called `FACK`.
- `processClientsWaitingReplicas()` wakes up all clients whose offset is now covered.

We could try `WAIT` on real servers. `WAITAOF` needs Redis 7.2, so what you read about it comes from the documentation and the source code.

## check: Check yourself

:::quiz
? WAIT 2 100 answers 1. What is true?
- [x] The change is on the primary, and one replica has confirmed it
- [ ] The change was taken back, because two were needed
- [ ] No replica has it
> WAIT never takes anything back. It only counts.
? You have one replica. What does WAIT 2 0 do?
- [ ] It answers 1 at once
- [x] It waits forever
- [ ] It gives an error
> There will never be a second replica, and 0 means no limit. Always set a time.
? The power fails in the whole building. Which answer gave you the most safety?
- [ ] WAIT with 1
- [ ] WAIT with 2
- [x] WAITAOF with 1 and 1
> Memory is empty after a power cut. Only what is on a disk comes back.
:::

## challenge: Does the change survive?

:::challenge wait-survive

## next: Who decides?

In all these lessons, somebody noticed that the primary was gone and chose a new one. The next module is about [Sentinel](/learn/sentinel-basics). It shows how several watchers agree on that.

## refs
- src: replication.c waitCommand | Counts the replicas, or waits
- src: replication.c waitaofCommand | The same for the disk
- src: replication.c replicationSendAck | The answer of a replica
- src: replication.c processClientsWaitingReplicas | Wakes up the clients
- doc: https://redis.io/docs/latest/commands/wait/ | WAIT, and what it doesn't promise
- doc: https://redis.io/docs/latest/commands/waitaof/ | WAITAOF
