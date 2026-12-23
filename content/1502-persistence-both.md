---
title: Running RDB and AOF together
minutes: 11
summary: You can use snapshots and the append-only file at the same time. After a restart, Redis then loads only the log, because it is newer. The snapshot is for you, as one file that is easy to copy away. Turn the log on while Redis is running. If you do it with a restart, Redis starts empty.
versions: Tried on Redis 7.0. The rules are the same in 8.12.
objectives:
- Say what each of the two files is good for
- Turn on the log without losing the data
- Explain why a snapshot and a rewrite never run at the same time
concepts:
- Snapshot
- Append-only file
- Base file
- AOF rewrite
- Backup
- Child process
---
## problem: One line in the settings file, and everything is gone

A team has used snapshots for a year. Now they want the append-only file too. They write `appendonly yes` into the settings file, and restart Redis at a quiet hour.

Redis starts with 0 keys. Some hours later there are a few changes, and Redis saves a snapshot. It overwrites the good `dump.rdb` from yesterday.

Each step looked right. What went wrong?

## concept: Two files, two jobs

If both are on, each file has its own job:

- **The log is for Redis.** After a restart, Redis loads it, because it knows more: every change up to the last second.
- **The snapshot is for you.** It is one small file that never changes after it is finished. You can copy it to another computer at any time.

Think of a book that you write. You save after every sentence on your own computer. And once a day you give a printed copy to a friend. If the computer stops, you go on with your own file. If the house burns down, you are happy about the copy.

**The important rule:** with `appendonly yes`, Redis doesn't look at `dump.rdb` when it starts. This is also true if there is no log yet. So the team from the beginning got an empty server.

## example: Turn on the log the right way

Do it while Redis is running and has its data in memory:

1. Copy the newest `dump.rdb` to a safe place.
2. Turn the log on: `CONFIG SET appendonly yes`. Redis now writes all its data to a first base file.
3. Wait until this is finished. `INFO persistence` must show these two lines:

```text
aof_rewrite_in_progress:0
aof_last_bgrewrite_status:ok
```

4. Write the setting into the settings file: `CONFIG REWRITE`. If you forget this, the next start uses the old setting.
5. Now you can restart. Compare `DBSIZE` before and after.

## visual: What does the second file cost?

:::lab durability

1. Compare the rows "Log, everysec" and "Snapshots and log, everysec". Is the loss different? Is the start quicker?
2. Compare what they write to the disk in an hour.
3. Move "Time between snapshots" to 60 minutes. What changes?

:::reveal What you should see
1. No. Both can lose two seconds, and both need 3 minutes to start. After a restart Redis reads only the log.
2. The log alone writes about 3 GB. With snapshots it is about 39 GB.
3. Now it is only about 7 GB in an hour. The loss is still two seconds, because the log takes care of it. So there is no reason to save snapshots every few minutes.
:::

## application: Good settings for both

For most servers with important data, this is a good start:

```text
appendonly yes
appendfsync everysec
save 3600 1
```

- The log protects you from a crash.
- One snapshot in an hour is enough for copies to another place.
- Each snapshot and each rewrite needs extra memory for a short time. So keep some memory free. [The lesson about fork](/learn/rdb-snapshots) explains why.

**When is it not worth it?** A cache that may start empty needs neither of the two. And if you make your backups in another way, `save ""` turns snapshots off.

## performance: Never two at the same time

A snapshot and a rewrite do the same kind of work. A child process writes all data to the disk. Two of them together would need twice the extra memory, and the disk would be too busy. So Redis allows only one child process at a time:

| What runs now | What you ask for | What happens |
|---|---|---|
| A snapshot | `BGREWRITEAOF` | Redis notes it and starts the rewrite afterwards |
| A rewrite | `BGSAVE` | Redis refuses with an error |
| A rewrite | `BGSAVE SCHEDULE` | Redis notes it and saves afterwards |
| One of the two | The time of a save rule is over | Redis waits |

`INFO persistence` shows `aof_rewrite_scheduled:1` while a rewrite is waiting.

## internals: A log with a snapshot inside

This part is for people who like to read code. You don't need it for the questions.

- The base file of the log is a snapshot, in the same format as `dump.rdb`. The setting is `aof-use-rdb-preamble`, and it is on by default. So the log is really a snapshot and the changes since.
- `loadDataFromDisk()` in `server.c` looks at `appendonly` first. If it is on, the function doesn't touch `dump.rdb`.
- `serverCron()` starts what was scheduled, as soon as `hasActiveChildProcess()` says no.
- At a normal stop, Redis puts the log on the disk and also saves a snapshot, if there is a save rule.

## check: Check yourself

:::quiz
? The setting is appendonly yes. There is no log yet, but dump.rdb holds a million keys. How many keys does Redis have after the start?
- [ ] A million, because it finds the snapshot
- [x] None
- [ ] It doesn't start
> With this setting Redis looks only for the log. Turn the log on while Redis is running.
? Snapshots and the log are both on. What is the snapshot good for?
- [ ] Redis starts faster with it
- [ ] Less is lost in a power cut
- [x] It is one file that is easy to copy away as a backup
> After a restart Redis reads only the log. The snapshot is for you.
? A rewrite is running, and you send BGSAVE. What happens?
- [x] Redis refuses. BGSAVE SCHEDULE would wait for its turn
- [ ] Both run at the same time
- [ ] The rewrite is stopped
> Only one child process may run at a time.
:::

## challenge: Turn on the log

:::challenge switch-order

## next: A copy that really works

A file on the same disk is not a backup. The last lesson of this part shows how to copy your data to another place, and how to be sure that the copy works.

## refs
- src: server.c loadDataFromDisk | Looks at the log first
- src: server.c serverCron | Starts a rewrite that was waiting
- src: rdb.c bgsaveCommand | BGSAVE and BGSAVE SCHEDULE
- src: redis.conf aof-use-rdb-preamble | The base file is a snapshot
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | How to turn on the log without losing data
- doc: https://redis.io/docs/latest/commands/config-rewrite/ | CONFIG REWRITE
