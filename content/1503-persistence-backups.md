---
title: Backups you have actually restored
minutes: 12
summary: A backup is a copy in another place, and it must work when you need it. You can copy dump.rdb at any time. Copying the append-only file needs more care, because it has several files. Since Redis 8.10 the command BACKUP does this for you. Load a backup on a test server now and then, or you only hope that it works.
versions: The commands that begin with BACKUP, and the setting preload-file, came with Redis 8.10. Copying dump.rdb works in every version.
objectives:
- Copy a snapshot and the append-only file safely
- Make a backup with BACKUP START, SEAL and CLEANUP
- Test a backup before you need it
concepts:
- Backup
- Snapshot
- Base file
- Incremental file
- Manifest
- Checksum
---
## problem: 200 backups, and none of them works

A program copies `dump.rdb` to another computer every night. After seven months the disk breaks. Now the team needs the backup for the first time.

The newest file is too short: the disk of the other computer was full, and nobody noticed. The older files are fine, but the spare server has an old version of Redis. It says `Can't handle RDB format version 17`.

Nobody had ever tried to load one of these files.

## concept: What makes a backup

A copy is a backup only if three things are true:

1. **It is in another place.** A second file on the same disk breaks together with the first one.
2. **It is older than your mistake.** If somebody deletes all keys at noon, a copy from five past twelve is empty. So keep several copies, for example one for each hour of the last two days, and one for each day of the last month.
3. **You have loaded it once.** Until then you only hope.

A [[replica]] is not a backup. It copies every change within a moment, mistakes included.

## example: Copy a snapshot

You can copy `dump.rdb` at any time, also while Redis is saving. Redis writes to another file first, and gives it the name `dump.rdb` only when it is complete. So under this name there is always a whole file.

```text
redis-cli BGSAVE
redis-cli INFO persistence
cp /var/lib/redis/dump.rdb /mnt/backup/dump-2026-12-22.rdb
redis-check-rdb /mnt/backup/dump-2026-12-22.rdb
```

Wait after the second line until it shows `rdb_bgsave_in_progress:0` and `rdb_last_bgsave_status:ok`. The last line checks the copy and not the original. This is how the team would have noticed the file that was too short.

## concept: Copy the log

The log has several files that belong together: the [[base file]], the [[incremental file]] and the [[manifest]]. A rewrite during your copy would change the manifest and delete old files. Then your copy has parts that don't fit.

**Before Redis 8.10** you have to prevent this yourself:

1. Turn automatic rewrites off: `CONFIG SET auto-aof-rewrite-percentage 0`.
2. Check that `INFO persistence` shows `aof_rewrite_in_progress:0`.
3. Copy the whole folder `appendonlydir`.
4. Turn automatic rewrites on again: `CONFIG SET auto-aof-rewrite-percentage 100`.

**Since Redis 8.10** there are commands for this:

| Command | What it does |
|---|---|
| `BACKUP START` | A child process writes a new base file. Clients go on working |
| `BACKUP STATUS` | Says how far it is |
| `BACKUP SEAL` | Closes the backup. It holds the data of this moment |
| `BACKUP LIST` | Shows the files that you can copy |
| `BACKUP CLEANUP` | Deletes the files on this computer, after you have copied them |

It is like a parcel. You put things in, and as long as it is open, you can add more. When you seal it, its content is final, and you can send it.

This works also if the append-only file is turned off.

## visual: From the start to the copy

:::lab durability backup

1. Press "BACKUP START", and then "BACKUP SEAL" at once. What does Redis say?
2. Press "Wait until the base file is ready". Then press "Clients add 100 keys" twice, and "BACKUP SEAL". How many keys are in the backup?
3. Press "Clients add 100 keys" again. Does the backup change?
4. Press "Copy the files to another computer", and then "BACKUP CLEANUP".

:::reveal What you should see
1. An error. The base file is not ready yet, so there is nothing to close.
2. 1,200. The base file has 1,000 keys, and the 200 new ones are in the incremental file. The seal decides which moment you get, not the start.
3. No. The server has 1,300 keys now, but the backup stays at 1,200.
4. Your copy brings back 1,200 keys. The files on this computer are gone, and there is room for the next backup.
:::

## application: Test it, every month

1. Take the newest backup from the other place, not from the server.
2. Start a spare Redis with it. It must have the same version or a newer one.
3. Compare the number of keys, and look at some keys that you know.
4. Write down how long it took. This is how long your users would wait in a real accident.

**How to load it.** For a snapshot, [the lesson about restarting](/learn/rdb-recovery) shows all steps. Since Redis 8.10 there is a shorter way. Write one line into the settings file of the spare server:

```text
preload-file rdb:/restore/dump-2026-12-22.rdb
```

or, for a backup made with `BACKUP`:

```text
preload-file aof:/restore/appendonly.aof.manifest
```

Redis then loads exactly this file and nothing else, whatever `appendonly` says. If the file is missing or damaged, Redis doesn't start. So you notice it at once.

## performance: Not everything at once

`BACKUP START` costs as much as a snapshot: a [[fork]], extra memory, and all data written to the disk. If you have several servers, start them one after another. Copying the files also keeps the disk busy, so do it at a quiet time.

While a backup is open, Redis starts no automatic rewrite, and the incremental file grows. So don't leave it open for hours. Seal it as soon as you can.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `backupStartCommand()` in `aof.c` starts a normal rewrite of the log. When it is ready, the new base file gets a second name in the folder `backupdir`. This is a hard link, so it needs no extra room at first.
- `backupSealCommand()` calls `fsync()`, adds the incremental file in the same way, and writes a manifest for only these two files.
- `BACKUP ABORT` stops a backup that is not sealed yet.
- `loadDataFromDisk()` handles `preload-file` before anything else.

## check: Check yourself

:::quiz
? A program copies dump.rdb while Redis is saving a new snapshot. Is the copy good?
- [x] Yes. The new file gets this name only when it is complete
- [ ] No. It can hold half of the new snapshot
- [ ] Only if the log is turned off
> Under the name dump.rdb there is always a whole file.
? You start a backup at 12:00 and seal it at 12:20. Which data does it bring back?
- [ ] The data of 12:00
- [x] The data of 12:20
- [ ] It depends on when you copy it
> The base file is from the start, and the incremental file adds everything up to the seal.
? Why is a replica not a backup?
- [ ] It has only a part of the data
- [ ] It is too slow
- [x] It repeats every change at once, mistakes too
> If somebody deletes all keys, they are gone on the replica a moment later.
:::

## challenge: A backup, from start to test

:::challenge backup-order

## next: Back to the main thread

Your data is safe on the disk now, and also in another place. The next lesson goes back to the main thread. It shows what happens to all other clients while one slow command is running.

## refs
- src: aof.c backupStartCommand | Starts a backup
- src: aof.c backupSealCommand | Closes it and writes the manifest
- src: server.c loadDataFromDisk | preload-file comes before anything else
- src: rdb.c rdbSave | Writes to another file first
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | Backups, BACKUP and preload-file
- doc: https://redis.io/docs/latest/commands/backup-start/ | BACKUP START
