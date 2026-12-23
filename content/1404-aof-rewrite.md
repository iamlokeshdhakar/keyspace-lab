---
title: Keeping the append-only file small
minutes: 13
summary: The append-only file grows with every change, even if the data stays small. So Redis sometimes makes a new, short file from the data that it has in memory now, and deletes the old one. This is called a rewrite. A child process does the work, and no change is lost, even if the rewrite fails.
versions: The base file, the incremental files and the manifest exist since Redis 7.0. Before that, there was one single file, and Redis kept new changes in memory during a rewrite.
objectives:
- Explain why a rewrite reads the memory and not the old log
- Say which files belong to an append-only file, and what each one holds
- Predict when Redis starts a rewrite by itself
concepts:
- Append-only file
- AOF rewrite
- Base file
- Incremental file
- Manifest
- Child process
---
## problem: A million commands for one number

A website counts its page views with `INCR views`. After a million views, the data is still tiny: one key with one number. But the append-only file (AOF) has a million commands. Redis writes them in the form in which clients send them ([[RESP]]), so each needs 25 bytes. The file has 25 MB.

The size is not the only problem. After a restart, Redis has to run all these commands again, one after another. Yet it only needs one of them: `SET views 1000000`.

## concept: Write down the result, not the history

Redis solves this with a **rewrite**. The name is a little wrong, because Redis doesn't change the old file. It doesn't even read it. It makes a new file from the data in its memory:

1. Redis opens a new, empty file. All new changes go into this file from now on.
2. Redis starts a [[child process]], as it does for a [[snapshot]]. The child sees all data as it was at that moment, and writes it to another file.
3. When the child has finished, Redis uses the two new files and deletes the old ones.

So an append-only file is really made of two parts:

- The **base file** holds all the data as it was at one moment.
- The **incremental file** holds every change since then. "Incremental" means "what was added".

**Think of your bank account.** You don't keep every receipt since you were born. You write down today's balance (the base file), and from then on you only keep the new receipts (the incremental file).

## visual: Two files, and then new ones

The lab writes `incr.1` for the incremental file number 1, and `base.1` for the base file number 1. The clock only moves when you press a button.

:::lab aof rewrite

1. Press "Add 1, twenty times", then "Let 0.1 s pass". Look at "Files that Redis needs now". What does each file hold?
2. Press "Start a rewrite (BGREWRITEAOF)". Then press "Add 1 (INCR hits)" twice, and "Let 0.1 s pass". Where do the new commands go? Which files does Redis need now?
3. Press "Let 1 s pass" twice. What has changed?
4. Press "Kill the Redis process", then "Start Redis again". Is the value of hits still right?
5. Press "Reset" and repeat steps 1 and 2. This time, kill the process while the rewrite is running. Is anything lost?

:::reveal What you should see
1. `base.1` has no data, because the server started empty. `incr.1` holds the 20 commands. Together they need 480 bytes.
2. They go to `incr.2`. For now, Redis needs three files: `base.1`, `incr.1` and `incr.2`.
3. The rewrite is finished. `base.2` holds `hits=20`, and `incr.2` holds the two new commands. `base.1` and `incr.1` are deleted.
4. Yes, it is 22. Redis loaded 20 from the base file and ran the two commands from `incr.2`.
5. No. The new base file was not finished, so Redis doesn't use it. It loads `base.1` and runs all 22 commands from `incr.1` and `incr.2`.
:::

## example: The real files, and how to read the manifest

Redis keeps these files in the folder `appendonlydir`. On a server that has worked for some time, you may see this:

```text
appendonly.aof.3.base.rdb
appendonly.aof.7.incr.aof
appendonly.aof.manifest
```

The first two names have a number. Base files and incremental files are counted separately, so the numbers don't have to be the same. A rewrite that fails uses up a number for an incremental file, but not for a base file.

The third file is the [[manifest]]. It is a small text file that tells Redis which files belong together, and in which order to load them:

```text
file appendonly.aof.3.base.rdb seq 3 type b
file appendonly.aof.7.incr.aof seq 7 type i startoffset 48210
```

| Word | Meaning |
|---|---|
| `file` | The name of the file |
| `seq` | Its number (short for "sequence") |
| `type b` | It is a base file |
| `type i` | It is an incremental file |
| `startoffset` | At which position in the stream of all changes this file begins. You don't need it to read the data |

The name of the base file ends in `.rdb`. This is no mistake: with the default settings it is a snapshot, in the same format as `dump.rdb`. Redis can load it faster than a list of commands.

## performance: When does Redis start a rewrite?

You can start one with the command `BGREWRITEAOF`. Redis also starts one by itself, when **both** of these are true:

- The file is larger than 64 MB. The setting is `auto-aof-rewrite-min-size`.
- The file has grown by at least 100% since the last rewrite. The setting is `auto-aof-rewrite-percentage`. "Grown by 100%" means that it is twice as big.

**The calculation:** divide the size now by the size after the last rewrite, subtract 1, and multiply by 100.

| After the last rewrite | Now | Growth | Rewrite? |
|---|---|---|---|
| 100 MB | 200 MB | 200 / 100 - 1 = 1, so 100% | Yes: twice as big, and larger than 64 MB |
| 10 MB | 40 MB | 40 / 10 - 1 = 3, so 300% | No: it has grown enough, but it is smaller than 64 MB |
| 1,000 MB | 1,700 MB | 1,700 / 1,000 - 1 = 0.7, so 70% | No: large enough, but it hasn't doubled |

**What it costs.** A rewrite costs as much as a snapshot: a short stop at the start, copied pages of memory, and work for the disk. So Redis never does both at the same time:

- You send `BGREWRITEAOF` while a snapshot is being saved. Redis waits and starts the rewrite after that.
- You send `BGSAVE` during a rewrite. Redis refuses with an error. If you send `BGSAVE SCHEDULE`, it saves the snapshot as soon as the rewrite is finished.

If automatic rewrites fail three times in a row, Redis waits before it tries again: one minute, then two, then four, up to an hour. Without this rule, each failed try would leave one more incremental file on the disk.

## application: What to watch

- **`aof_rewrite_in_progress`** in `INFO persistence` is 1 while a rewrite is running.
- **`aof_last_bgrewrite_status`** should be `ok`. If it is `err`, look into the log of Redis. Often the disk is full: for a short time, the old and the new files are both there.
- **`aof_current_size` and `aof_base_size`** show how much the file has grown since the last rewrite.
- **Free memory.** A rewrite makes a child process. Changed pages are copied, as in [a snapshot](/learn/rdb-snapshots).

If your server is very busy during the day, you can start `BGREWRITEAOF` with a program at night. Then the file starts the day small, and Redis has less reason to do it at noon.

## internals: How the change to the new files stays safe

This part is for people who like to read code. You don't need it for the questions.

`rewriteAppendOnlyFileBackground()` first writes its buffer to the old file. Then it opens the new incremental file and makes the child process.

When the child has finished, `backgroundRewriteDoneHandler()` writes a new manifest under a temporary name. Then it gives this file the real name. Linux does this completely or not at all, so there is always one complete manifest. Only after that does Redis delete the old files.

If the rewrite fails, the old manifest is still right. It just has one more incremental file in its list.

## check: Check yourself

:::quiz
? What does the child process read during a rewrite?
- [ ] The old append-only file, to make it shorter
- [x] The data in its own memory, as it was when the rewrite began
- [ ] The file dump.rdb
> It writes down the data as it is, so it doesn't need the history.
? A rewrite fails halfway. What is lost?
- [x] Nothing
- [ ] The changes that came during the rewrite
- [ ] The old base file
> Redis deletes the old files only after the new ones are complete. Until then, the manifest lists the old files and also the new incremental file.
? After the last rewrite the file had 200 MB. Now it has 300 MB. Does Redis start a rewrite, with default settings?
- [ ] Yes, because it is larger than 64 MB
- [x] No, because it has only grown by 50%
- [ ] Yes, because it has grown by more than 64 MB
> 300 / 200 - 1 = 0.5, so 50%. It has to grow by 100%, so Redis waits until 400 MB.
:::

## challenge: Will it rewrite?

:::challenge aof-rewrite-trigger

## next: When the log is damaged

A power cut or a broken disk can damage the log. The next lesson shows when Redis repairs this by itself, and what you have to do if it doesn't.

## refs
- src: aof.c rewriteAppendOnlyFileBackground | Starts a rewrite
- src: aof.c openNewIncrAofForAppend | Opens the new incremental file first
- src: aof.c backgroundRewriteDoneHandler | Changes to the new files
- src: aof.c loadAppendOnlyFiles | Loads the base file, then the incremental files
- src: aof.c aofRewriteLimited | Waits longer after each failure
- src: redis.conf auto-aof-rewrite-percentage | When Redis starts a rewrite by itself
- doc: https://redis.io/docs/latest/commands/bgrewriteaof/ | The command BGREWRITEAOF
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | Log rewriting, and the files since Redis 7.0
