---
title: "When the primary stops: failover"
minutes: 15
summary: When the primary stops, a replica can become the new primary. This is called a failover. Changes that had not reached this replica are lost, even if the client got an OK for them. The new primary remembers the name of the old stream of changes, so the other replicas can go on without copying everything again.
objectives:
- Say exactly which changes a failover loses
- Explain why the new primary gets a new replication ID and keeps the old one as a second ID
- Decide whether a server gets a partial or a full sync after a failover
concepts:
- Failover
- Promote
- Replication ID
- Offset
- Confirmed change
- Partial sync
- Full sync
---
## problem: The payment that was confirmed and then gone

A customer pays for an order. The primary saves the payment in memory and answers `OK`. A moment later the computer of the primary breaks. The change had not been sent to the replica yet.

The replica takes over, and the shop works again. But the payment isn't there. Nobody made a mistake. It happened because the primary doesn't wait for its replicas before it answers.

## concept: A replica takes over

Making a replica the new primary is called **promoting** it. The whole change is called a **failover**. Who starts it?

- **A person:** you send `REPLICAOF NO ONE` to the replica. This means "you are nobody's replica any more".
- **[Sentinel](/learn/sentinel-basics):** a separate program that watches the servers and promotes a replica by itself.
- **Redis Cluster:** the servers of a [[cluster]] watch each other and do the same.

**What is lost?** The new primary only has the changes that had already arrived. Say the old primary was at offset 500, and the new one is at offset 460. Then the last 40 bytes of changes are gone. That is why Cluster, and Sentinel if you set no other order, prefer the replica with the highest [[offset]].

**Why does the new primary need a new ID?** From now on, there can be two different streams. Look at byte 461. On the old primary it belongs to the payment that nobody else received. On the new primary it belongs to the next change that some client makes. It is the same number, but different data. If both streams had the same [[replication ID]], a replica could mix them without noticing.

So the new primary does two things:

1. It takes a **new replication ID** for everything that comes after the failover.
2. It keeps the old ID as its **second ID**. Up to the failover, its data is the same as in the old stream.

## example: Three servers and their offsets

The numbers show how far each server had got when the primary A crashed. The old stream has the ID `X`.

| Server | Role | Has these bytes of stream X |
|---|---|---|
| A | Primary, crashes | 1 to 500 |
| B | Replica | 1 to 460 |
| C | Replica | 1 to 430 |

B is promoted, because it has more than C. B gets the new ID `Y`. Clients send new changes, and B reaches offset 520. Now compare what each server has:

```text
B:   1 ........................ 460 | 461 .... 520
     old stream X                     new stream Y

C:   1 ................. 430
     the same bytes as the beginning of B

A:   1 ........................ 460 | 461 .. 500
     the same as B                    changes that nobody else has
```

**C can go on.** Everything that C has is also the beginning of what B has. C only needs the bytes 431 to 520. That is a [[partial sync]].

**A can't go on.** Its bytes 461 to 500 are different from B's bytes 461 to 500. A can't take these changes back, so it needs a [[full sync]]. Its 40 bytes of extra changes are thrown away.

**How does B decide?** B remembers: "My second ID is X. I accept it for requests up to 461." Why 461 and not 460? Because a server asks for the first byte that it does *not* have. A server that has exactly the 460 common bytes asks for byte 461.

Say the [[backlog]] of B holds the bytes 200 to 520. B checks three things, in this order:

| Request | Does B know the ID? | Old ID: is the number at most 461? | Is the byte in the backlog? | Answer |
|---|---|---|---|---|
| `PSYNC X 431` (from C) | Yes, second ID | Yes | Yes | Partial sync |
| `PSYNC X 501` (from A) | Yes, second ID | No | | Full sync |
| `PSYNC X 151` | Yes, second ID | Yes | No, it starts at 200 | Full sync |
| `PSYNC Y 481` | Yes, its own ID | This rule is only for the old ID | Yes | Partial sync |
| `PSYNC W 400` | No | | | Full sync |

## experiment: Crash the primary too early

The clock stands still until you press "Next step (0.1 s)" or "Let the clock run". So you can crash the primary before the changes arrive.

:::lab replication failover

1. Set "Delay to node-b" and "Delay to node-c" to 5 steps.
2. Press "Make 4 changes", and then at once "Crash the primary". Read the lines under "What happened". How many changes are lost?
3. Press "Bring node-a back as a replica". Which sync does it get, and why?
4. Press "Reset". Press "Make 4 changes", then "Next step (0.1 s)" until nothing is on the way. Now press "Crash the primary", and then "Bring node-a back as a replica". What is different?

:::reveal What you should see
1. Nothing happens yet. You only made the connections slower.
2. All four changes, 120 bytes. The clients had already got an `OK` for them. `node-b` had received nothing, so it takes over with the offset 0.
3. A full sync. `node-a` asks for byte 121 of the old stream. The new primary had received nothing from the old one before it took over. So it knows no byte of the old stream, and it can't continue from byte 121.
4. Nothing is lost, and `node-a` gets a partial sync. All servers had the same 120 bytes when the primary crashed.
:::

## application: How to lose less

You can't get the risk down to zero, but you can make it small.

- **`WAIT` after an important change.** `WAIT 1 100` waits until one replica has the change, for at most 100 milliseconds. If the answer is 0, your program knows that the change is not safe yet.
- **`min-replicas-to-write 1`** with `min-replicas-max-lag 10`. The primary then refuses changes if no replica has reported to it in the last 10 seconds. The client gets the error `NOREPLICAS Not enough good replicas to write.`

Why is the second one useful? Imagine that the network breaks in two. The old primary still runs, and some clients can still reach it. The replicas can't. On their side of the network, a replica has already been promoted. The old primary doesn't know this and goes on accepting changes. All these changes will be thrown away when it comes back. With this setting, it stops accepting them after about 10 seconds.

**Decide which data may live with this risk.** If a page view is lost, nobody minds. A payment is different. Save payments in a database that writes them safely to a disk before it says "done", for example PostgreSQL.

## performance: What more safety costs

If your program waits for a replica, each change takes at least one more [[round trip]] over the network. In the same data centre that is often less than a millisecond. Between two continents it can be 100 milliseconds or more. By default Redis is fast and doesn't wait. With `WAIT` you decide for each change.

## internals: shiftReplicationId()

When a replica is promoted, `replicationUnsetMaster()` calls this small function:

```c
void shiftReplicationId(void) {
    /* The old ID becomes the second ID. */
    memcpy(server.replid2, server.replid, sizeof(server.replid));
    /* It is valid up to the first byte after the common part. */
    server.second_replid_offset = server.master_repl_offset + 1;
    /* Make a new random ID. */
    changeReplicationId();
}
```

(The comments are ours.) You can see the results in `INFO replication`: `master_replid` is the current ID, `master_replid2` is the second ID, and `second_repl_offset` is the limit for it. A server that has never seen a failover shows only zeros as its second ID, and the limit is -1.

A replica also keeps its own backlog of the stream that it receives. That is why it can help the other replicas immediately after it was promoted.

## check: Check yourself

:::quiz
? Why does the promoted replica keep the old replication ID as its second ID?
- [ ] So that the old primary can take over again
- [x] So that the other replicas can go on with a partial sync
- [ ] So that clients can find it again
> Up to the failover, all servers have the same stream. The other replicas only know its old name.
? The old primary had 90 bytes of changes that no replica received. It comes back as a replica. What happens to these changes?
- [ ] The new primary adds them to its data
- [ ] They are sent to all other servers
- [x] They are thrown away in the full sync
> A replica always takes over the data of its primary. Redis doesn't mix two versions.
? The primary answered OK for a change and then crashed. When is this change lost?
- [ ] Never, because OK means that it is safe
- [x] When it had not reached the replica that takes over
- [ ] Always
> OK only means that the primary has the change. It says nothing about the replicas.
:::

## challenge: Partial or full?

:::challenge second-id

## next: Ask before you say "done"

A failover loses changes that no replica has. The last lesson of this module shows how your program can ask whether a change is safe.

## refs
- src: replication.c shiftReplicationId | New ID, and the old one becomes the second ID
- src: replication.c masterTryPartialResynchronization | Checks both IDs and the backlog
- src: replication.c replicationUnsetMaster | Turns a replica into a primary
- src: replication.c checkGoodReplicasStatus | The check behind min-replicas-to-write
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/replication/ | How the replication ID works
- doc: https://redis.io/docs/latest/commands/wait/ | WAIT, and what it doesn't promise
- doc: https://redis.io/docs/latest/commands/replicaof/ | REPLICAOF
