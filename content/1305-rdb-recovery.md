---
title: Restarting from a snapshot
minutes: 11
summary: When Redis starts, it fills its memory from the files on the disk. If the append-only file is turned on, Redis reads that file and ignores the snapshot. When Redis stops normally, it writes a new snapshot over the old one. If you know these two rules, you can bring back a backup safely.
versions: The messages in this lesson are from Redis 7.0. The rules are the same in the source code of 8.12.
objectives:
- Say what Redis does with dump.rdb when it stops and when it starts
- Bring back a backup without overwriting it
- Check a backup before you need it
concepts:
- Snapshot
- Save rule
- Backup
- Append-only file
- SIGTERM
---
## problem: The backup that disappeared

A program has deleted all keys by mistake. But there is a backup from last night: a file with the name `dump.rdb`. An engineer wants it back:

1. The engineer moves the backup into the folder of Redis, over the `dump.rdb` that is there.
2. The engineer restarts Redis.

Redis is still empty. And the file `dump.rdb` has no keys in it any more. The backup is gone.

What went wrong? A restart means "stop, then start". When Redis stops normally, it saves its memory to `dump.rdb`. The memory was empty. So Redis wrote an empty snapshot over the backup, and then it loaded that empty snapshot.

## concept: What Redis does when it stops and starts

**Rule 1: a normal stop writes a new snapshot.** A normal stop is the command `SHUTDOWN`, or the signal [[SIGTERM]] that the operating system sends. If at least one [[save rule]] is set, Redis then saves all data to `dump.rdb`. With the default settings there are three rules, so this happens. With `SHUTDOWN NOSAVE` Redis stops without saving.

After a crash there was no normal stop, so there is no new snapshot. The last finished one is still there.

**Rule 2: Redis loads only one of its two kinds of files.** Redis can also write every change to an [[append-only file]], called AOF. The next module explains it. The setting `appendonly` decides what Redis loads at the start:

| Setting | What Redis loads |
|---|---|
| `appendonly no` (default) | `dump.rdb` |
| `appendonly yes` | The append-only file. Redis doesn't look at `dump.rdb` |

So if `appendonly` is `yes`, a good `dump.rdb` in the folder doesn't help you.

## example: Bringing back a backup, step by step

Always work with a copy of the backup, never with the only one.

1. Stop Redis without saving: `redis-cli SHUTDOWN NOSAVE`.
2. Copy the backup into the folder of Redis: `cp /backup/dump.rdb /var/lib/redis/dump.rdb`. The folder is in the setting `dir`.
3. Check that the settings file has the line `appendonly no`, and start Redis. It then loads the snapshot.
4. Check that the data is there. `DBSIZE` tells you how many keys there are.
5. If you want to use the append-only file, turn it on now: `CONFIG SET appendonly yes`. Redis then writes a new one from the data in its memory. Wait until `INFO persistence` shows `aof_rewrite_in_progress:0`.
6. Change `appendonly` in the settings file too. Otherwise the next start uses the old setting.

## visual: Try it yourself

:::lab rdb restore

1. Do what the engineer did: press "Copy the backup into the folder", then "Stop Redis (SHUTDOWN)", then "Start Redis". How many keys are there?
2. Press "Reset". Now begin with "Stop without saving (SHUTDOWN NOSAVE)", then copy the backup, then start Redis.
3. Press "Reset" and do the same as in step 2. But before you start Redis, press "Change appendonly to yes".

:::reveal What you should see
1. None. Redis saved its empty memory over the backup when it stopped.
2. All 500 keys are back.
3. None. With `appendonly yes`, Redis doesn't look at `dump.rdb`. And if you stop Redis normally now, it even overwrites the file with an empty one.
:::

## application: Backups that work

- A `dump.rdb` on the same disk is not a backup. If the disk breaks, both are gone. Copy the file to another computer again and again, for example every night.
- Check that the last save worked. `INFO persistence` shows `rdb_last_bgsave_status:ok`.
- Test a file with the program `redis-check-rdb`. It reads the file and tells you if it is damaged.
- Practise. Load a backup on a test server now and then.

## performance: How long does the start take?

Redis answers no normal commands while it loads the file. Clients get an error that begins with `LOADING`. The time depends on the size of the data and on the disk. We measured 7 seconds for 8 million short texts, which need 1.4 GB in memory. With 50 GB that would be some minutes. Measure it with your own data. The log of Redis says how long it took: `DB loaded from disk: 12.345 seconds`.

If your users can't wait that long, keep a [[replica]] that can take over.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `finishShutdown()` in `server.c` writes the last snapshot when Redis stops, if there is at least one save rule.
- `loadDataFromDisk()` decides which file is loaded. If the append-only file is on but doesn't exist, the memory stays empty.
- Since Redis 8.10 there is also the setting `preload-file`. It names one file that Redis loads at the start, whatever the other settings say.

## check: Check yourself

:::quiz
? The setting appendonly is yes. You put a good dump.rdb in the folder and start Redis. What does it load?
- [ ] The newer of the two files
- [ ] Both, the snapshot first
- [x] The append-only file
> With appendonly yes, Redis doesn't look at dump.rdb when it starts.
? You want to stop Redis without touching the file `dump.rdb`. Which command do you use?
- [ ] SHUTDOWN
- [x] SHUTDOWN NOSAVE
- [ ] SAVE
> A normal SHUTDOWN writes the memory to dump.rdb, if there is a save rule.
? You copy a backup over dump.rdb while Redis is running. Then you restart Redis with SHUTDOWN and a new start. What happens, with default settings?
- [ ] Redis loads the backup
- [x] Redis overwrites the backup when it stops, and then loads what it had before
- [ ] Redis refuses to start, because the file has changed
> A normal stop saves the memory to dump.rdb. Stop Redis first, and copy the backup after that.
:::

## challenge: Put the steps in order

:::challenge restore-order

## next: Losing less

With snapshots, a crash can lose minutes. The next lesson shows a second way to save data: Redis writes down every change when it happens.

## refs
- src: server.c loadDataFromDisk | Append-only file or snapshot
- src: server.c finishShutdown | The snapshot at a normal stop
- src: rdb.c rdbLoad | Reads the file
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | Backups, and how to bring them back
- doc: https://redis.io/docs/latest/commands/shutdown/ | The command SHUTDOWN
