---
title: Primary and replica
minutes: 10
summary: A replica is a second Redis server that keeps a copy of the first one, the primary. Only the primary accepts changes, and it sends each of them to its replicas. Replicas can answer reads, and one of them can take over if the primary breaks. A replica is not a backup.
versions: The command was called SLAVEOF before Redis 5.0. Many answers still say master and slave.
objectives:
- Say what a replica is good for, and what it isn't
- Connect a replica to a primary
- Read the most important lines of INFO replication
concepts:
- Primary
- Replica
- Asynchronous
- Offset
- Failover
---
## problem: One computer, one accident

A shop has everything on one Redis server: carts, sessions, prices. It saves snapshots and a log. One afternoon the computer breaks.

The files are safe. But starting a new computer, copying the files and loading 20 GB takes half an hour. For half an hour the shop is closed.

What if a second server had been ready the whole time?

## concept: One writes, the others copy

- The **[[primary]]** accepts all changes. Older texts call it "master".
- A **[[replica]]** has a copy of all its data. Older texts call it "slave".

Think of a teacher who writes on the board, and students who copy every line. The teacher doesn't wait for them. If the teacher gets ill, a student who has copied everything can go on.

This is how one change travels:

1. A client sends `SET price:17 20` to the primary.
2. The primary changes its data and answers `OK`.
3. It sends the same command to all replicas.
4. Each replica runs it and now has the new price, too.

Look at the order of 2 and 3. The client gets its answer before the replicas have the change. This is called [[asynchronous]]. It is quick, but it also means that a change can be lost. This module comes back to that several times.

## example: Three commands

You need two servers. On the second one you say whom it should copy:

```redis
REPLICAOF 10.0.0.1 6379       # copy the server with this address
INFO replication              # how is it going?
REPLICAOF NO ONE              # stop copying, and be a primary yourself
```

Here is an example with three servers. The new replica had an old key of its own. After `REPLICAOF`, this key was gone. So be careful: **a replica throws away its own data first.**

And this is what a replica answers if you try to change something there:

```text
> SET x 1
(error) READONLY You can't write against a read only replica.
```

That is good. A change that only one replica has would make a mess.

If the primary has a password, write it into the settings of the replica: `masterauth`, and `masteruser` if you use a user name. To keep the connection after a restart, put `replicaof 10.0.0.1 6379` into `redis.conf`.

## visual: Watch the changes travel

`node-a` is the primary. `node-b` and `node-c` are its replicas. A change has 30 bytes, and the "offset" counts all bytes that a server has received.

:::lab replication

1. Press "Make 3 changes". Look at the data of the two replicas.
2. Press "Next step (0.1 s)" three times. Which replica gets the changes first?
3. Press "Let the clock run", and "Make 1 change" several times.

:::reveal What you should see
1. Only the primary has the new values. The changes are still on the way.
2. `node-b` after one step, `node-c` after three. The connection to `node-c` is slower.
3. The replicas are always a little behind, and always catch up again.
:::

## concept: What a replica is good for

| You want | Does a replica help? |
|---|---|
| Go on quickly when the primary breaks | Yes. This is called a [[failover]] |
| Answer more reads | Yes, but the answers can be a moment old |
| Accept more changes | No, every change still goes to the one primary |
| Make snapshots without disturbing the primary | Yes, let the replica do it |
| Get back a key that was deleted by mistake | No! |

The last line is important. If somebody sends `FLUSHALL`, the replica copies this, too, within a millisecond. **A replica is not a backup.** [Module 15](/learn/persistence-backups) shows how to make one.

:::note trap
A primary that saves nothing and starts again by itself is dangerous. It comes back empty. Its replicas copy the empty server, and then all data is gone everywhere. If the primary doesn't save its data, don't let it restart by itself.
:::

## application: Is it working?

These are real lines from the primary of our test:

```text
role:master
connected_slaves:2
slave0:ip=127.0.0.1,port=7312,state=online,offset=137789083,lag=1
slave1:ip=127.0.0.1,port=7313,state=online,offset=137789083,lag=1
master_repl_offset:137789083
```

- `connected_slaves` must be as high as the number of your replicas.
- `state=online` means that the replica has a complete copy.
- `lag=1` means that it reported one second ago. A healthy replica reports every second.
- If its `offset` is the same as `master_repl_offset`, it has everything.

On the replica, look at `master_link_status`. It must be `up`. An alarm for this line costs nothing and helps a lot.

**How many replicas?** One is the least. With two, you still have one left during a repair. More make sense only if you need them for reading, because the primary has to send every change to each of them. A replica can also copy another replica. That takes work off the primary.

## internals: Only results travel

This part is for people who like to read code. You don't need it for the questions.

Not every command goes to the replicas exactly as the client sent it. `SPOP` removes a member by chance. If the replica also chose by chance, the copies would differ. So the primary sends the result: `SREM set member`. The log of Module 14 [works the same way](/learn/aof-log).

`call()` in `server.c` hands each change to `propagateNow()`. From there it goes to the log, and through `replicationFeedSlaves()` to the replicas.

A replica doesn't delete expired keys on its own. It waits until the primary tells it with a `DEL` or `UNLINK`. But if a client asks for such a key, the replica already answers `(nil)`.

## check: Check yourself

:::quiz
? Somebody deletes all keys on the primary by mistake. What do the replicas have?
- [ ] All the old data
- [x] Nothing, they copied the deleting too
- [ ] The data from yesterday
> A replica copies every change, also the bad ones. Only a backup helps here.
? The primary can't keep up with all the changes. Does a second replica help?
- [ ] Yes, it takes over half of them
- [x] No, all changes still go to the primary
- [ ] Yes, if it is quicker
> Replicas help with reading. For more changes, you need several primaries, and that is a cluster.
? A server with old data gets the command REPLICAOF. What happens to this data?
- [x] It is thrown away
- [ ] It is mixed with the data of the primary
- [ ] It is sent to the primary
> A replica is an exact copy. So the old data has to go first.
:::

## challenge: What is it good for?

:::challenge replica-use

## next: After a break

As long as the connection holds, copying is simple. But what does a replica do when it was away for eight seconds?

## refs
- src: replication.c replicaofCommand | REPLICAOF
- src: replication.c replicationFeedSlaves | Sends each change to the replicas
- src: server.c propagateNow | To the log and to the replicas
- src: redis.conf replica-read-only | Why a replica refuses changes
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/replication/ | Replication
- doc: https://redis.io/docs/latest/commands/replicaof/ | REPLICAOF
