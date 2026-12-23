---
title: "Full sync: copy everything"
minutes: 12
summary: A new replica needs a complete copy. The primary makes a snapshot and sends it, the replica loads it, and then it gets the changes that came in the meantime. These changes have to wait somewhere. If too many are waiting, the primary closes the connection, and everything begins again.
versions: Redis 8 uses two connections for a full sync. Redis 7 uses one. The compression of the stream came with 8.12.
objectives:
- Name the steps of a full sync
- Estimate how long it takes
- Explain why it can start again and again, and stop that
concepts:
- Full sync
- Snapshot
- Child process
- Output buffer
- Copy-on-write
---
## problem: The replica that never gets ready

A team adds a replica to a server with 40 GB. After six minutes the connection breaks. The replica tries again. After six minutes it breaks again. This goes on all night, and the primary is slower than usual the whole time.

The network is fine. The replica is fine. What is wrong?

## concept: Four steps

Imagine that you copy a thick book for somebody, while the author still changes it.

1. **Make a snapshot.** The primary starts a [[child process]] that writes down all data, exactly as it was at this moment.
2. **Send it.** The snapshot goes over the network.
3. **Load it.** The replica throws its old data away and reads the snapshot.
4. **Catch up.** Clients have gone on changing things since step 1. The replica now gets all these changes.

The changes of step 4 must wait somewhere during steps 1 to 3. And here is the answer to the riddle: if too many are waiting, the primary closes the connection. Otherwise it would run out of memory itself.

## example: A real full sync

This is from the log file of a replica with Redis 7.0.15. The data had a million keys and 302 MB in memory. Both servers were on the same computer:

```text
58:03.576  Full resync from master
58:03.590  receiving streamed RDB from master with EOF to disk
58:04.843  Flushing old data
58:05.327  Loading DB in memory
58:06.220  Done loading RDB, keys loaded: 1000002
58:06.220  Finished with success
```

| Step | Time |
|---|---|
| Make and send the snapshot | 1.3 s |
| Delete the old data | 0.5 s |
| Load the new data | 0.9 s |
| **Together** | **2.6 s** |

With 40 GB it is more than a hundred times as much, plus the real network. So think in minutes, not in seconds.

## visual: Too many changes

The data has 10 GB. The network and the loading manage 100 MB in a second.

:::lab replication fullsync

1. How long does it take? How many MB of changes are waiting in the meantime?
2. Set "New changes" to 3 MB/s, then to 10.
3. Leave it at 10, and choose 4 GB as the hard limit.
4. Press "Reset", and choose "One, as in Redis 7".

:::reveal What you should see
1. 203 seconds, so more than three minutes. 201 MB are waiting, and they all fit on the replica.
2. With 3 MB/s the primary closes the connection after 167 seconds. With 10 MB/s it happens after only 51. The replica begins again, and never gets ready.
3. Now there is room for all changes. It takes about four minutes, and it works.
4. With one connection, all changes wait on the primary. So even 1 MB in a second is too much here.
:::

:::note simulation
The lab calculates with speeds that never change. In a real sync, the speed goes up and down, and the snapshot is often smaller than the data in memory.
:::

## concept: Where do the changes wait?

**Redis 7: on the primary.** There is one connection, and it is busy with the snapshot. So the changes wait in the [[output buffer]] on the primary. This costs memory exactly on the server that has the most to do.

**Redis 8: on the replica.** It opens a second connection. One brings the snapshot, the other brings the changes at the same time. The replica keeps them until the snapshot is loaded. Only when its place is full, the rest waits on the primary.

The limits are in the setting `client-output-buffer-limit replica 256mb 64mb 60`:

- 256 MB are waiting: the primary closes the connection at once.
- More than 64 MB are waiting for over 60 seconds: it closes it too.

In Redis 8, the replica collects at most as much as the first number, too, unless you set `replica-full-sync-buffer-limit`.

## application: Help a sync to finish

**1. Raise the limit.** Multiply the changes in a second by the time of the whole sync, and add some room:

```text
10 MB in a second × 220 seconds = 2.2 GB

CONFIG SET client-output-buffer-limit "replica 4gb 1gb 120"
```

The primary needs this memory free. Otherwise you only move the problem.

**2. Choose a quiet time.** At night there are fewer changes, so fewer have to wait.

**3. One replica after another.** For each full sync the primary needs a [[fork]]. If several replicas ask within 5 seconds (`repl-diskless-sync-delay`), they share one snapshot. But if you connect one every ten minutes, each gets its own.

**4. Avoid it.** A bigger backlog turns many full syncs into partial ones.

:::note trap
While a replica copies everything, it can't answer with good data. Before the loading, it still answers with its old data (`replica-serve-stale-data yes`). During the loading it answers with the error `LOADING`. Take it out of the list of readers for this time.
:::

## performance: What the primary pays

- **The fork** stops it for a moment. In our test it was 16 ms for 1.4 GB, so think of about 12 ms for each GB.
- **Memory:** pages that change during the snapshot exist twice. This is [[copy-on-write]] from Module 13.
- **The network:** 40 GB have to go through the line, together with all normal answers.

Redis 8.12 can also compress the stream of changes with the setting `repl-compression`. This helps if the servers are far apart. In a local network it mostly costs processor time. It is off at first, and it needs a Redis that was built with this option.

## internals: Without a file

This part is for people who like to read code. You don't need it for the questions.

- `startBgsaveForReplication()` in `replication.c` begins. With the normal setting `repl-diskless-sync yes`, the child sends the snapshot directly over the network and writes no file.
- The replica normally saves it to its own disk first, in `readSyncBulkPayload()`, and loads it from there.
- `checkClientOutputBufferLimits()` in `networking.c` watches the limits. If a limit is smaller than the backlog, Redis uses the size of the backlog. Otherwise a replica could get 300 MB from the backlog and be closed because of that.

## check: Check yourself

:::quiz
? Clients change data during a full sync. What happens to these changes?
- [ ] The primary refuses them
- [x] They wait, and the replica gets them after the snapshot
- [ ] They are missing on the replica
> At the end the replica has the snapshot and everything that came after it.
? A full sync breaks after four minutes, again and again. What is the most likely reason?
- [ ] The backlog is too big
- [ ] The replica has too many cores
- [x] Too many changes are waiting, and the limit is reached
> The primary protects its memory and closes the connection. Raise the limit, or choose a quiet time.
? Why are two connections better than one?
- [x] The changes can wait on the replica instead of the primary
- [ ] The snapshot becomes smaller
- [ ] The primary doesn't need a child process any more
> The primary has the most work already. So it's good if the memory is needed elsewhere.
:::

## challenge: How much has to wait?

:::challenge sync-buffer

## next: Always a little behind

The copy is ready, and the replica follows the primary. But it is always a tiny bit behind. When does that matter?

## refs
- src: replication.c startBgsaveForReplication | Starts the snapshot for replicas
- src: replication.c readSyncBulkPayload | The replica receives it
- src: networking.c checkClientOutputBufferLimits | When the primary closes the connection
- src: redis.conf repl-diskless-sync | Send it without a file
- src: redis.conf replica-full-sync-buffer-limit | How much the replica collects
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/replication/ | Replication, and syncs without a disk
