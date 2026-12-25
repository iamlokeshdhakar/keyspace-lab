---
title: Replication
minutes: 12
summary: A replica was away for a moment. Does it need all data again, or only the last few bytes? One function in the primary decides this with two questions. You read it, and see the answers in the log of a real server.
versions: All replicas share one buffer since Redis 7.0.
objectives:
- Read the decision between a partial and a full sync
- Find the reason for a full sync in the log
- Explain how three replicas can share one buffer
concepts:
- Replication ID
- Offset
- Backlog
- Partial sync
- Full sync
---
## problem: Only gone for a second

The network had a short problem, and a replica lost its connection for one second. Your data has 40 GB. Must the primary send all of it again?

Usually not. But sometimes it does, and then you want to know why.

## concept: A bookmark

You and a friend read the same long book. Your friend was away for a while and comes back with a bookmark: "I was on page 751."

You can read the missing pages to them, if two things are true. It must be the same book, and you must still have the pages from 751 on.

- The book is the [[replication ID]].
- The page is the [[offset]]. It counts the bytes that the primary has sent.
- The pages that you still have are the [[backlog]].

If both are true, there is a [[partial sync]]. Otherwise the replica gets everything, with a [[full sync]].

## example: What the log says

We cut the connection of a replica, on two real servers of version 7.0.15. The replica came back at once. The log of the primary said:

```text
Replica 127.0.0.1:7398 asks for synchronization
Partial resynchronization request from 127.0.0.1:7398 accepted.
Sending 0 bytes of backlog starting from offset 51.
```

Then we made the backlog very small, 16 KB, and stopped the replica for a moment. In the meantime, a client wrote 60 KB:

```text
Unable to partial resync with replica 127.0.0.1:7398
for lack of backlog (Replica request was: 78).
```

The replica had to get all data again. We have divided the long lines of the log here, so that they fit.

## visual: The two questions

:::lab source try-partial-resync

1. Go through the steps. The replica names the ID X, but the server now has the ID Y. Why is the answer still "yes"?
2. What would happen if the replica asked for place 120?
3. How many bytes does the primary send?

:::reveal What you should see
1. The server was a replica before, with the same history X. It remembers this old ID, and up to which place it is valid. So a [[failover]] doesn't force all other replicas to begin again.
2. Place 120 isn't in the backlog any more. The log would say "for lack of backlog", and there would be a full sync.
3. 50, instead of all data.
:::

## concept: One buffer for all

A primary has three replicas. Does it keep every change three times? No. `replicationFeedSlaves()` writes each change once, into a chain of blocks. Every replica only has a pointer: "I am at this block, at this place."

The backlog uses the same blocks. When nobody needs a block any more, it is deleted.

So three replicas cost almost the same memory as one. But one very slow replica keeps many blocks alive.

## application: What this means for you

- **Read the log of the primary** when a full sync surprises you. It always says the reason.
- **Make the backlog big enough:** the bytes that you write in a second, multiplied by the seconds that a replica may be away. 1 MB is the normal value, and this is often too small.
- **Don't build your own replica** to hear about changes. The format is made for Redis itself. Use a [stream](/learn/streams-basics) for your own messages.

## performance: The expensive part

Passing on the changes is cheap. The expensive part is a full sync: a [[fork]], all data over the network, and a buffer that grows until the replica is ready.

The primary doesn't need its disk for this. With `repl-diskless-sync yes`, the normal setting, it sends the data directly.

## internals: Two programs in one file

This part is for people who like to read code. You don't need it for the questions.

`replication.c` is hard to read at first, because both ends of the connection are in this one file. Sort the functions first:

| Primary | Replica |
|---|---|
| `replicationFeedSlaves()`: passes changes on | `connectWithMaster()`: calls the primary |
| `syncCommand()`: a replica asks for data | `syncWithMaster()`: says hello, step by step |
| `masterTryPartialResynchronization()`: decides | `readSyncBulkPayload()`: gets all data |

- `replicationCron()` runs on both sides, once a second. It looks for lost connections and calls again.
- `syncWithMaster()` never waits. It does one step and ends. The event loop calls it again when the next answer is there.
- `shiftReplicationId()` runs when a replica becomes the primary. It keeps the old ID as the second one, and makes a new ID.

## check: Check yourself

:::quiz
? A replica has the right ID, but its place is no longer in the backlog. What happens?
- [ ] A partial sync from the oldest place that is left
- [x] A full sync
- [ ] The replica stays without new data for ever
> Some bytes are missing. So the replica needs everything again.
? Three replicas are connected. How often does the primary store a new change for them?
- [x] Once
- [ ] Three times
- [ ] Not at all
> All of them share the same chain of blocks. Each one only remembers its place.
? After a failover, the other replicas ask the new primary with the old ID. Can they get a partial sync?
- [x] Yes, the new primary also knows its old ID
- [ ] No, the ID is different
- [ ] Only in a cluster
> The new primary keeps the old ID as a second one, and remembers up to which place it is valid.
:::

## challenge: Full or partial?

:::challenge which-sync

## next: Is this key mine?

The last lesson reads a cluster. There, a server asks itself before every command if it is responsible at all.

## refs
- src: replication.c masterTryPartialResynchronization | The two questions
- src: replication.c replicationFeedSlaves | Write once for all
- src: replication.c shiftReplicationId | From replica to primary
- src: replication.c syncWithMaster | The side of the replica
- src: server.h replBufBlock | One block of the chain
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/replication/ | Replication
