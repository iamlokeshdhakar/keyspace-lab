---
title: Move whole slots in one go
minutes: 11
summary: Since Redis 8.4, a cluster can move whole ranges of slots at once. The new server first gets a copy, while the old one goes on answering everything. Only at the end is there a very short pause, and then the slots change their owner. The clients see one MOVED, and never ASK.
versions: The command CLUSTER MIGRATION came with Redis 8.4. Since 8.10, reshard and rebalance of redis-cli use it if every server runs 8.4 or later.
objectives:
- Name the steps of this move
- Compare it with moving keys one by one
- Say what is left when the connection breaks in the middle
concepts:
- Cluster
- Hash slot
- Snapshot
- Fork
- Redirect
---
## problem: One slot in two places

Moving a slot [key by key](/learn/cluster-ask) works. But as long as it lasts, the slot is in two places:

- Each `ASK` costs one more trip.
- `MGET` can fail with `TRYAGAIN`.
- One very big key stops the old server while it travels.
- If the tool crashes in the middle, the slot stays half moved until somebody repairs it.

## concept: Copy first, then switch

Imagine that a doctor's practice moves. Bad way: carry each patient's file over by itself, and tell each patient where their file is right now. Good way: **copy** all the files at night, add what is new in the morning, close the door for a minute, and then hang up the new address.

Redis already knows how to copy data that is changing. It does this for [every new replica](/learn/replication-fullsync). The new way uses the same trick for a few slots:

1. **Snapshot.** The old server makes a [[fork]], and the copy of the process sends all keys of these slots.
2. **New changes.** Meanwhile, every new change also goes to the new server, on a second connection.
3. **Short pause.** When the new server has almost caught up, the old one lets all changes wait, and sends the rest.
4. **Switch.** The new server takes the slots and tells everybody.
5. **Clean up.** The old server deletes its copy.

Until step 4, the old server answers everything. This is called **atomic slot migration**. Atomic means: all or nothing.

## example: Ask the new server to fetch it

You send the command to the server that should **get** the slots:

```redis
CLUSTER MIGRATION IMPORT 0 1000
CLUSTER MIGRATION STATUS ALL
CLUSTER MIGRATION CANCEL ALL
```

`IMPORT` answers with the ID of a task. The work goes on in the background, and `STATUS` shows how far it is.

We couldn't try this on a real server, because our test server is older. The steps come from the source code of Redis 8.12.2 and the official docs.

## visual: The same commands, two ways

The left side moves key by key, and the right side in one go. Both get exactly the same commands.

:::lab slot-migration compare

1. Press "Start both moves" and then "Next step" five times. Look at the keys on server B. Who answers for them on each side?
2. Press "10 steps" twice. Compare "Answered with ASK", "Refused, TRYAGAIN" and "Changes that had to wait".
3. Press "Reset". Set "Commands per step" to 4 and "Commands that change something" to 100%. Start both moves, and press "10 steps" four times.

:::reveal What you should see
1. On the left, B answers, after `ASK`. On the right, A still answers for all keys, and the clients can't see the copy on B.
2. On the left: 10 times `ASK` and 3 errors. On the right: no `ASK`, no error, and one change that waited for one step. But the right side takes longer.
3. The left side finishes. The right side never catches up, because more changes arrive than B can take in. After some time it gives up and begins again.
:::

## experiment: The connection breaks

In this version, both moves are half done.

:::lab slot-migration failure

1. Press "Break the connection of A and B". What is on server B now, left and right?
2. Press "10 steps". Then press "Repair the connection" and "10 steps" twice more.

:::reveal What you should see
1. On the left, 5 keys are on B and 7 on A. Clients can still read them with the help of `ASK`. On the right, B throws its copy away. A is still the owner, and the clients notice nothing.
2. The right side starts again by itself and finishes. The left side stays half moved until you press "redis-cli --cluster fix".
:::

## performance: What it costs

- **Memory on the old server,** as with every [fork](/learn/rdb-snapshots).
- **Memory on the new server** for the changes that arrive in the meantime.
- **A short pause.** During step 3, the old server lets **all** changes wait, also those for other slots. Reads go on. Normally it takes only milliseconds. After at most 10 seconds, the server gives up and goes on as before.
- **All or nothing.** If something breaks at 95%, it starts again from zero. So move very many slots in several parts.

## application: Which way should I use?

- **All servers have 8.4 or later:** use the new way. From version 8.10, `redis-cli --cluster reshard` does it for you.
- **Older servers:** key by key, in a quiet hour.
- **Take the newest small version,** for example 8.4.6 and not 8.4.0. Several errors in this part were repaired after the first version.

Neither way helps against one [hot key](/learn/problem-hot-keys). It moves with its slot, and then the new server has the problem.

## internals: Two small programs that talk

This part is for people who like to read code. You don't need it for the questions.

The code is in `cluster_asm.c`. `asmCreateImportTask()` creates the task on the new server. On the old one, `asmFeedMigrationClient()` copies each new change into the second connection.

When less than 1 MB is missing, `clusterAsmHandoff()` starts the pause. You can change this limit with `cluster-slot-migration-handoff-max-lag-bytes`. If the connection breaks, `asmImportSetFailed()` cleans up, and `asmCron()` tries again.

## check: Check yourself

:::quiz
? During this new kind of move, a client asks the old server for a key that the new one has already copied. What does it get?
- [ ] ASK
- [ ] TRYAGAIN
- [x] The value
> The old server is the owner of every key until the switch.
? The connection breaks in the middle. What is left on the new server?
- [ ] Half of the keys, which clients reach with ASK
- [x] Nothing. It throws its copy away and begins again
- [ ] A slot that you have to repair
> All or nothing: that's the meaning of atomic.
? What has to wait during the short pause?
- [ ] All reads and all changes in the cluster
- [ ] Only changes in the slots that move
- [x] All changes on the old server
> Reads go on. The waiting changes are done when the slots have a new owner.
:::

## challenge: Key by key, or in one go?

:::challenge which-move

## next: When nobody planned the move

Until now, slots moved because you wanted it. In the next module a primary breaks. Then its slots need a new owner too, and nobody is there to give a command.

## refs
- src: cluster_asm.c asmCreateImportTask | Creates the task
- src: cluster_asm.c asmFeedMigrationClient | Sends new changes, too
- src: cluster_asm.c clusterAsmHandoff | The short pause
- src: cluster_asm.c asmImportSetFailed | Cleans up after a failure
- src: cluster_asm.c asmCron | Tries again
- src: redis.conf cluster-slot-migration-handoff-max-lag-bytes | When the pause begins
- doc: https://redis.io/docs/latest/commands/cluster-migration/ | CLUSTER MIGRATION
- doc: https://redis.io/docs/latest/develop/whats-new/8-4/ | New in Redis 8.4
