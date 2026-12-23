---
title: "PSYNC: how a replica catches up"
minutes: 13
summary: Primary and replica both count the bytes of all changes, so both know how far the replica has got. After a short break the replica only gets the part that it missed. After a long break it needs a complete new copy. The size of the backlog decides which of the two it is.
versions: The same in Redis 7 and 8.
objectives:
- Explain what offset, replication ID and backlog mean
- Decide whether a replica that comes back gets a partial or a full sync
- Calculate how large the backlog should be
concepts:
- Primary
- Replica
- Replication ID
- Offset
- Backlog
- Partial sync
- Full sync
---
## problem: A replica was away for eight seconds

A shop has a primary and a replica. The network between the two fails for eight seconds. The primary goes on accepting changes. When the network is back, the replica is a little behind.

The shop has 40 GB of data. Must the primary send all 40 GB again? Or only the changes of these eight seconds?

## concept: Every byte has a number

When a client changes something on the primary, the primary also sends this command to its replicas. All these commands together form one long stream of bytes. The primary counts the bytes. The number of the last byte is called the **offset**.

Say every change is a command of 30 bytes:

| Change | Bytes in the stream | Offset of the primary after it |
|---|---|---|
| First | 1 to 30 | 30 |
| Second | 31 to 60 | 60 |
| Third | 61 to 90 | 90 |

The replica counts too. If it has received only two changes, its offset is 60. So it is 90 - 60 = 30 bytes behind. This difference is called the [[replication lag]].

**The stream also has a name.** An offset alone is not enough, because another primary could also have reached byte 60, with different changes. So each stream has a **replication ID**, a random text of 40 characters. It is like a book: "page 60" only helps you if you also know which book. The ID is the title of the book, and the offset is the page.

**The primary remembers the newest part.** It keeps the last part of the stream in a piece of memory called the **backlog**. When the backlog is full, the oldest bytes are overwritten. So a replica that was away can ask for bytes that it missed, as long as they are still in the backlog.

## example: The replica comes back

The primary has the ID `8371b4fb` (shortened here) and the offset 9,000. Its backlog holds the bytes 4,200 to 9,000. A replica was away and has the offset 5,000. It sends the command `PSYNC` with two things: the ID that it knows, and the number of the first byte that it doesn't have.

```text
Replica to primary:   PSYNC 8371b4fb 5001
Primary to replica:   +CONTINUE
Primary to replica:   the bytes 5001 to 9000
```

This is a **partial sync**: 4,000 bytes, and the replica is up to date. The primary has checked two things:

1. **Is it the same stream?** Yes, the ID is right.
2. **Are the bytes still there?** Yes, byte 5,001 is in the backlog, because the backlog starts at 4,200.

Now imagine that the replica was away for longer and has only the offset 3,000:

```text
Replica to primary:   PSYNC 8371b4fb 3001
Primary to replica:   +FULLRESYNC, with its ID and offset
Primary to replica:   a snapshot of all the data, then the changes that came after it
```

Byte 3,001 is no longer in the backlog. The replica needs a **full sync**. It throws its data away and gets everything again.

## visual: Break the connection and repair it

In this lab, `node-a` is the primary, and `node-b` and `node-c` are its replicas. The clock stands still until you press "Next step (0.1 s)" or "Let the clock run". A change is 30 bytes, and the backlog has room for 8 changes.

:::lab replication

1. Press "Make 3 changes". Then press "Next step (0.1 s)" and watch the offset of each replica. How many steps does each one need?
2. Press "Disconnect node-b", then "Make 3 changes", then "Reconnect node-b". Read the newest lines under "What happened". Which sync was it?
3. Press "Next step (0.1 s)" until nothing is on the way. Press "Disconnect node-b", then "Make 3 changes" four times, then "Reconnect node-b". What is different?
4. Press "Reset" and set the size of the backlog to 600 bytes. Then do step 3 again.

:::reveal What you should see
1. `node-b` needs one step and `node-c` needs three, because the connection to `node-c` is slower. Then both have the offset 90, like the primary.
2. A partial sync. `node-b` asked for byte 91, and the backlog still had it. So it gets only the 90 bytes that it missed.
3. A full sync. Twelve changes are 360 bytes, but the backlog holds only 240. The primary has already overwritten the bytes that `node-b` needs.
4. A partial sync. Now there is room for 20 changes, so the twelve changes are still there.
:::

## performance: How large should the backlog be?

The setting is `repl-backlog-size`. The default is 1 MB, which is small. Ask yourself two questions: how many bytes of changes does the primary send in a second? And how long may a replica be away without a full sync? Multiply the two numbers.

**An example:** the primary sends 5 MB of changes per second, and a replica should survive a break of 60 seconds.

```text
5 MB per second × 60 seconds = 300 MB
```

With the default of 1 MB, this replica would need a full sync after a break of only 0.2 seconds. The backlog needs memory only once, even if there are many replicas.

You find the bytes per second by looking at `master_repl_offset` in `INFO replication` twice. If it grows by 50 MB in 10 seconds, that is 5 MB per second.

The next lesson shows what a full sync costs, and why you want to avoid it.

## application: Watch it on a real server

We broke the connection between two real servers with Redis 7.0.15. This is what the primary wrote into its log file. The first break was very short:

```text
Partial resynchronization request from 127.0.0.1:7312 accepted.
Sending 0 bytes of backlog starting from offset 137789084.
```

Then we stopped the replica for a moment and made 30,000 changes on the primary. That was about 4 MB, and the backlog had room for 1 MB:

```text
Unable to partial resync with replica 127.0.0.1:7312 for lack of backlog
(Replica request was: 137789084).
Starting BGSAVE for SYNC with target: replicas sockets
```

Do you see "for lack of backlog" often in your log file? Then make the backlog bigger. You can do this while Redis runs: `CONFIG SET repl-backlog-size 300mb`.

`INFO stats` counts the results, too:

| Number | What it counts |
|---|---|
| `sync_full` | Full syncs |
| `sync_partial_ok` | Partial syncs that worked |
| `sync_partial_err` | Replicas that asked for a partial sync and got a full one |

## internals: Where the decision is made

This part is for people who like to read code. You don't need it for the questions.

`masterTryPartialResynchronization()` in `replication.c` makes the decision. It also accepts a second, older ID. The lesson about failover explains why.

`replicationFeedSlaves()` adds every change to the stream. The backlog and all replicas share the same blocks of memory. So the backlog needs its memory only once, even with many replicas.

## check: Check yourself

:::quiz
? A replica sends PSYNC with the right ID and byte 6,001. The backlog holds the bytes 5,500 to 7,000. What does the replica get?
- [x] A partial sync with the bytes 6,001 to 7,000
- [ ] A full sync
- [ ] The bytes 5,500 to 7,000
> The ID is right and byte 6,001 is in the backlog. So the primary sends only what is missing.
? Two replicas have the offset 9,000, but different replication IDs. What does that mean?
- [ ] They have the same data
- [x] They belong to different streams, and their data can be different
- [ ] One of them is too slow
> The offset is only the page number. You also have to know which book it is.
? sync_partial_err goes up every day. What should you do first?
- [ ] Add a second replica
- [x] Make repl-backlog-size bigger
- [ ] Turn off the replica at night
> The replicas come back too late: the bytes that they need are already overwritten.
:::

## challenge: How large must the backlog be?

:::challenge backlog-size

## next: Copy everything

Sometimes a partial sync isn't possible, and a new replica always needs everything. The next lesson follows a full sync step by step.

## refs
- src: replication.c masterTryPartialResynchronization | Partial or full sync
- src: replication.c replicationFeedSlaves | Adds every change to the stream
- src: replication.c addReplyReplicationBacklog | Sends the part that is missing
- src: replication.c slaveTryPartialResynchronization | What the replica does
- src: redis.conf repl-backlog-size | The size of the backlog
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/replication/ | Replication
- doc: https://redis.io/docs/latest/commands/psync/ | PSYNC
