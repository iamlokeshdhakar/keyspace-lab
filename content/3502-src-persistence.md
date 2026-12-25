---
title: RDB and AOF
minutes: 12
summary: What is on the disk if the power fails right now? Whoever writes code for files must ask this after every line. You read how Redis writes a snapshot and the append-only file, and see on a real server what happens when the work is interrupted.
versions: The append-only file has several files and a manifest since Redis 7.0.
objectives:
- Follow a snapshot from the command to the finished file
- Explain why a crash never leaves half a file under the real name
- Say what Redis does when the disk is slow
concepts:
- Snapshot
- Append-only file
- Fork
- fsync
- Manifest
---
## problem: The power fails, exactly here

Redis is writing 40 GB to the disk. In the middle of it, the power fails. After the start, there is a file with half of the data.

If Redis loaded this file, half of your customers would be gone. How does the code prevent that?

## concept: Write a clean copy first

You want to correct an important letter. You don't write on the only copy. You take a new sheet, and write everything on it. Only when it is finished do you throw the old one away.

Redis does this with every [[snapshot]]:

1. Write everything into a new file with another name, `temp-16304.rdb`.
2. Call [[fsync]], so that it is really on the disk.
3. Give it the name `dump.rdb`. The operating system does this in one single step.
4. Call `fsync` for the folder, so that the new name is safe, too.

Before step 3, `dump.rdb` is the old file, and it is whole. After step 3, it is the new one, and it is whole. There is no moment in between.

## example: We killed it

On a real server of version 7.0.15, we started a snapshot. We made it very slow, and ended the child process in the middle:

```text
> BGSAVE
Background saving started

$ ls
dump.rdb  temp-16304.rdb
$ kill -9 16304
$ ls
dump.rdb
```

The log says `Background saving terminated by signal 9`. Redis has deleted the unfinished file. The old `dump.rdb` was still there, and after a restart Redis loaded it without a problem.

If the power fails, nobody can clean up. Then the file `temp-...rdb` stays in the folder. Redis never loads it, and you can delete it.

## visual: One call, two processes

:::lab source rdb-save-background

1. Go through the steps. Which lines does the child run, and which the parent?
2. Why does Redis remember the number 25 before the [[fork]]?
3. Who notices that the child is done?

:::reveal What you should see
1. The first half of the `if` is for the child, the second half for the parent. The same call gives each of them another answer.
2. These 25 changes will be in the file. When the child is done, Redis subtracts 25 from the counter. Then the rest are the changes that are not saved yet.
3. `serverCron()` in the parent. It looks again and again if a child has ended.
:::

## concept: The log writes at the end

The [[append-only file]] works in another way. Each turn of the event loop does this:

1. Every command that changes something is added to a buffer in memory.
2. Before the sleep, `flushAppendOnlyFile()` writes the whole buffer into the file, with one call.
3. Then comes the `fsync`. With `always` it happens at once, before the answers go out. With `everysec`, a background thread does it once a second.

## visual: The disk is slow

:::lab source flush-aof

1. Go through the steps. For how long does Redis wait at most?
2. Where are the new changes during this time?
3. Which number in `INFO` tells you that this has happened?

:::reveal What you should see
1. Two seconds. After that it writes, even if it has to wait for the disk.
2. In the memory. If the computer crashes now, they are lost. So with `everysec` you can lose about two seconds, and not only one.
3. `aof_delayed_fsync`. It should always stay the same. If it grows, your disk is too slow.
:::

## application: What this means for you

- **Leave room on the disk** for a second snapshot. While Redis writes, both files exist.
- **Watch `aof_delayed_fsync`** and `rdb_last_bgsave_status`.
- **Know what `always` means.** If the disk reports an error, Redis ends itself. It has promised that an `OK` is on the disk, and it can't keep this promise any more.

## performance: Who pays for it?

- **A snapshot:** the parent pays for the fork, and for every page of memory that changes while the child is writing.
- **The log:** the main thread pays for the writing. This is usually only a copy into the memory of the operating system, and so it is quick.

## internals: How the log gets shorter

This part is for people who like to read code. You don't need it for the questions.

`rewriteAppendOnlyFileBackground()` in `aof.c` has a clever order:

1. It writes the rest of the buffer.
2. It opens a new, empty file for the changes from now on.
3. Only then does it start the child. The child writes a new base file.
4. When the child is done, `backgroundRewriteDoneHandler()` writes a new [[manifest]]. This is the list of the files that count.
5. At the very end, it deletes the old files.

Until step 4, the old list is valid, with all its files. So a crash at any moment leaves a complete log. The manifest does here what the new name does for the snapshot.

## check: Check yourself

:::quiz
? The power fails while Redis writes a snapshot. What does it load after the start?
- [x] The last complete dump.rdb
- [ ] The unfinished temp file
- [ ] Nothing
> The new file gets the name dump.rdb only when it is complete.
? appendfsync is everysec, and the disk is very slow. How much can you lose?
- [ ] Nothing
- [x] About two seconds
- [ ] About one hour
> Redis waits up to two seconds for the background thread before it writes.
? appendfsync is always, and the disk reports an error. What does Redis do?
- [ ] It changes to everysec
- [ ] It writes a warning and goes on
- [x] It ends itself
> It can't keep its promise any more that every OK is on the disk.
:::

## challenge: In the right order

:::challenge safe-file

## next: To another server

A replica gets its first copy with the same code. The next lesson looks at both ends of this connection.

## refs
- src: rdb.c rdbSaveBackground | The fork
- src: rdb.c rdbSave | New file, fsync, new name
- src: aof.c flushAppendOnlyFile | One write for each turn
- src: aof.c rewriteAppendOnlyFileBackground | First a new file, then the fork
- src: aof.c backgroundRewriteDoneHandler | The new manifest
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | Snapshots and the append-only file
