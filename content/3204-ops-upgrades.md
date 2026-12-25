---
title: Upgrades and incident response
minutes: 13
summary: A new version can read old files, but an old version can't read new ones. So an upgrade has a moment after which you can't easily go back. You learn the order in which servers get the new version, and what to do in the first minutes when something goes wrong.
versions: FAILOVER exists since Redis 6.2. Redis 7.0.15 writes files of RDB version 10, 8.8.6 writes 14, and 8.12.2 writes 17.
objectives:
- Upgrade several servers without losing orders
- Know the moment after which you can't go back
- Follow a fixed plan when something breaks
concepts:
- Primary
- Replica
- Failover
- Full sync
- Snapshot
- Backup
---
## problem: No way back

The change from Redis 8.8 to 8.12 went well. Two hours later, one program has a problem with the new version. "Let's go back," somebody says.

The old Redis starts, reads the file `dump.rdb`, writes `Can't handle RDB format version 17`, and stops. The last [[backup]] is two hours old. Now the team has to choose: live with the problem, or lose two hours of orders.

## concept: New reads old, old can't read new

A new video player plays old films. But an old player can't play a new kind of disc. It is the same with Redis. Each version can read its own files and all older ones, but no newer ones. It doesn't matter what is in the file.

This is also true between servers. In a [[full sync]], the [[primary]] sends such a file to its [[replica]]:

| Primary | Replica | Full sync |
|---|---|---|
| 8.8 | 8.12 | Works |
| 8.12 | 8.8 | Fails |

So the order is always the same: **first the replicas, and the primary last**.

## example: What the old server says

We gave a server of version 7.0.15 a file with the number 17 at its beginning. This is all that it wrote before it ended:

```text
# Can't handle RDB format version 17
# Fatal error loading the DB: Invalid argument. Exiting.
```

You can look at the number yourself, before you try to go back:

```text
$ head -c 9 dump.rdb
REDIS0017
```

`REDIS` is the name, and `0017` is the version of the file.

## visual: Practise it here

:::lab operations upgrade

1. Press "Upgrade node-a" at once, although it is the primary. What do the users notice, and what about the two replicas?
2. Press "Reset". Press "Make a backup", then "Upgrade node-b" and "Upgrade node-c". How many seconds could nobody write?
3. Press "Failover to node-b". What does it say about `node-a` now? Then press "Upgrade node-a" and "Let node-c follow the primary".
4. Now go back: press "Put 8.8 back on node-b". What do you lose?

:::reveal What you should see
1. Nobody can write for 20 seconds. Then both replicas get no new data, because they can't read the file of the new version.
2. Zero. The primary kept working all the time.
3. `node-a` follows `node-b` for now, but a full copy would fail. So upgrade it soon. At the end all three run 8.12, and the users noticed nothing.
4. All orders since the backup. Before the failover, going back was easy. After it, it is expensive.
:::

## application: The steps on real servers

1. **Read what is new** in every version between your old one and the new one. Test your programs with the new one.
2. **Make a backup** with the old version, and copy it to another place. [This lesson](/learn/persistence-backups) shows how. This is your way back, and only this file.
3. **One replica after the other:** stop it, install the new version, start it. Then wait. `INFO replication` must show `master_link_status:up`, and the offset must be the same as on the primary.
4. **Change the roles.** On the primary, type `FAILOVER TO 10.0.0.6 6379 TIMEOUT 5000`. With Sentinel, use `SENTINEL FAILOVER mymaster`. In a cluster, use `CLUSTER FAILOVER` on the replica.
5. **Let the other replicas follow the new primary.** After `FAILOVER`, they still follow the old one. Type `REPLICAOF 10.0.0.6 6379` on each of them. Sentinel and a cluster do this for you.
6. **Upgrade the old primary at once.** Now it is the only old server, and its next full sync would fail.

`FAILOVER` stops writes for a moment, waits until the replica has everything, and then changes the roles. So no confirmed change is lost. We tried it with three real servers of version 7.0.15: after one command the roles had changed, and the third server still followed the old primary.

:::note trap
Always give a `TIMEOUT`. Without it, the primary refuses writes for as long as the replica needs, even for ever. And don't add `FORCE`, unless you accept that some changes may be lost.
:::

## application: From 8.8 to 8.12

- **A cluster node may not start.** The setting `cluster-bus-port-protected-mode` is on now. [The lesson about security](/learn/ops-security) says what to do.
- **Keep one settings file for each version.** An old Redis stops when it finds a setting that it doesn't know.
- **Wait with new commands**, until you are sure that you will not go back.

**How long is a version supported?** The documentation says: a standard version gets repairs until six months after the next one. An extended version, such as 8.2, gets them for five years. If you upgrade only once a year, choose an extended one.

## performance: The first ten minutes

Something is broken, and nobody planned it. Write this list now, not on that day:

1. **Tell the others.** One person decides. Another person writes down what happens, and when.
2. **Look, and don't touch.** Save the answers of `INFO`, `SLOWLOG GET 50`, `CLIENT LIST` and `LATENCY LATEST`, and the last lines of the log. After a restart, they are gone.
3. **Stop the damage.** Turn off the job or the program that causes it.
4. **Then repair it.** Change one thing at a time, and watch the numbers.

[The lesson about a bad night](/learn/problem-incident) lets you practise this.

**Don't restart as the first step.** You lose all the hints, and loading the data takes time. Without snapshots and without a log, you also lose all data. And then the replicas copy the empty server.

**Work on a copy.** If a file is damaged, copy it first. Then use `redis-check-rdb` or `redis-check-aof` on the copy. `redis-check-aof --fix` cuts off everything after the damage.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `RDB_VERSION` in `rdb.h` is 17 in this release. Every new version of the file adds one.
- `rdbLoadRioWithLoadingCtxInternal()` in `rdb.c` reads the number at the beginning of the file. If it is higher than its own, it stops there.
- `failoverCommand()` in `replication.c` has a long comment with all steps of a failover.

## check: Check yourself

:::quiz
? Why do the replicas get the new version first?
- [ ] They have less data
- [x] A new replica can read the file of an old primary, but not the other way round
- [ ] The primary can never be stopped
> In a full sync, the primary sends a file of its own version.
? After the failover, you want to go back to the old version. What do you need?
- [ ] Only the old program
- [ ] The file dump.rdb of the new primary
- [x] The backup from before the upgrade, and you lose all changes since then
> The old version can't read the new files.
? A primary without snapshots and without a log crashes. A tool restarts it at once. What do the replicas do?
- [ ] They give their data to the primary
- [x] They copy the empty server
- [ ] One of them becomes the primary
> The primary comes back empty and is still the primary. Turn on persistence there, or turn off the automatic restart.
:::

## challenge: Can it read the file?

:::challenge rdb-downgrade

## next: Inside the building

Now you can run Redis. The last three modules open its source code. They begin with a map.

## refs
- src: rdb.h RDB_VERSION | 17 in this release
- src: rdb.c rdbLoadRioWithLoadingCtxInternal | A newer file is refused here
- src: replication.c failoverCommand | All steps, in the comment
- doc: https://redis.io/docs/latest/operate/oss_and_stack/install/upgrade/cluster/ | Upgrade a cluster
- doc: https://redis.io/docs/latest/operate/oss_and_stack/install/version-mgmt/ | How long a version is supported
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/admin/ | Upgrade without stopping
- doc: https://redis.io/docs/latest/commands/failover/ | FAILOVER
