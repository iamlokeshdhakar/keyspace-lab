---
title: "The append-only file: saving every change"
minutes: 12
summary: With the append-only file, Redis writes every change to a log on the disk. After a restart it repeats these changes. On its way to the disk, a change passes three places. How safe it is depends on how far it has come. If only the Redis process is killed, no confirmed change is lost. A power cut can lose more.
objectives:
- Name the three places that a change passes, and say what destroys each of them
- Say when a change is confirmed
- Explain why a killed Redis process loses less than a power cut
concepts:
- Append-only file
- Buffer
- Page cache
- write()
- fsync
- Confirmed change
---
## problem: Is the order saved or not?

A shop counts its orders in Redis. A client sends `INCR orders`, and Redis answers `1001`. So the client thinks that order 1001 is saved. One moment later the power goes off.

After the restart, does Redis say 1000 or 1001? Both can happen. It depends on how far the change had come on its way to the disk.

## concept: Three places on the way to the disk

A snapshot saves everything now and then. The **append-only file** (AOF) works differently. Redis writes every command that changes data at the end of a log. "Append" means "add at the end". After a restart, Redis runs all commands in the log again, and the data is back. You turn it on with the setting `appendonly yes`.

A program can't put bytes on the disk by itself. It has to ask the operating system (here: Linux). So a change passes three places:

1. **The [[buffer]] of Redis.** This is memory that belongs to the Redis process. Redis has run the command and collected it here for the log.
2. **The [[page cache]] of Linux.** Redis calls [[write()]] and hands the bytes to Linux. Linux puts them in its own memory first, because this is much faster than the disk.
3. **The disk.** Redis calls [[fsync()|fsync]]. This means: "Put it on the disk now, and tell me when that is done."

**Think of a letter.** While it lies on your desk, it is in the buffer. With `write()` you give it to the receptionist of your building. With `fsync()` you ask the receptionist to take it to the post office now, and you wait for the receipt. You stand for the Redis process. If you suddenly have to go home, the letter at the reception still gets sent. If the whole building burns down, which stands for a power cut, only the letters at the post office are safe.

| Place | The Redis process is killed | The power is cut |
|---|---|---|
| 1. Buffer of Redis | Lost | Lost |
| 2. Page cache of Linux | Safe: Linux is still running and writes it later | Lost |
| 3. Disk | Safe | Safe |

## example: One change, step by step

Redis calls `fsync()` about once a second. This is the default, and the next lesson shows the other choices. So this is what happens when a client sends `INCR orders`:

| Time | What happens | Where the change is | Killed now | Power cut now |
|---|---|---|---|---|
| 0.0 ms | Redis adds 1 in memory and notes the command | Buffer | Lost, but the client has no answer yet | The same |
| 0.1 ms | Redis calls `write()` | Page cache | Safe | Lost |
| 0.2 ms | Redis answers `1001` | Page cache | Safe | **Lost, although the client has its answer** |
| up to 1 s later | Redis calls `fsync()` in the background | Disk | Safe | Safe |

(The times are examples.) A change is **confirmed** when the client has its answer. Losing a change that is not confirmed is not so bad: the connection broke, so the client knows that something went wrong. Losing a confirmed change is bad, because nobody notices.

## visual: Kill the process, or cut the power

In this lab the clock stands still until you press a button. "Let 0.1 s pass" is enough for Redis to call `write()` and send its answers.

:::lab aof

1. Keep `everysec`. Press "Add 1 (INCR hits)" three times, then at once "Kill the Redis process". Are these changes lost? Were they confirmed?
2. Press "Reset". Press "Add 1 (INCR hits)" three times, then "Let 0.1 s pass", then "Kill the Redis process". Press "Start Redis again" and read the value of hits.
3. Press "Reset" and do the same, but press "Cut the power" this time.

:::reveal What you should see
1. The three changes are lost. But no client had an answer, so none of them was confirmed.
2. Nothing is lost: hits is 3. The changes were in the page cache, and Linux wrote them to the disk.
3. Three confirmed changes are lost, and hits is 0. The page cache is memory too. If you let one second pass before the power cut, they are safe.
:::

:::note simulation
The lab shows when Redis calls `write()` and `fsync()`. A real disk can cause extra trouble. Some disks have their own small memory and say "done" before the data is really safe. Some virtual machines and network disks do this too.
:::

## application: Snapshot or log?

| | Snapshot | Append-only file |
|---|---|---|
| Holds | All data as it was at one moment | Every change, in order |
| A crash can lose | Everything since the last save, often minutes | About one second, with the default setting |
| Size | Small | Larger, because it grows with every change |
| Start | Quick | Slower, because Redis runs the commands again |

To turn the log on while Redis is running, use `CONFIG SET appendonly yes`. Redis writes all its data to a first file and then adds the changes. So nothing is lost. Change the settings file too, or the next start uses the old setting.

:::note trap
Don't write `appendonly yes` into the settings file and restart, if Redis has data only in `dump.rdb`. With this setting, Redis looks only for the append-only file. There is none yet, so it starts empty. Use `CONFIG SET` on the running server first.
:::

## internals: The order of the steps

This part is for people who like to read code. You don't need it for the questions.

In each turn of the [[event loop]], Redis does this:

1. `call()` runs a command. If it changed data, `feedAppendOnlyFile()` adds it to the buffer, `server.aof_buf`.
2. When all waiting commands are done, `beforeSleep()` calls `flushAppendOnlyFile()`.
3. `flushAppendOnlyFile()` hands the whole buffer to Linux with one `write()`.
4. Only then does Redis send the answers.

That is why a killed process normally loses no confirmed change.

## check: Check yourself

:::quiz
? The setting is everysec, and the disk is quick. Somebody kills the Redis process, but the computer goes on running. How many confirmed changes are lost?
- [ ] Everything from the last second
- [x] None
- [ ] Everything since the last snapshot
> Before the client got its answer, the change was already in the page cache. That is memory of Linux, and Linux is still running.
? What does fsync() do that write() does not?
- [ ] It adds the change to the buffer of Redis
- [x] It makes Linux put the bytes on the disk
- [ ] It sends the bytes to a second server
> After write(), the bytes are usually only in the memory of Linux. A power cut destroys that memory.
? After a power cut, a change is gone, but the client never had an answer. Why is this not so bad?
- [ ] Linux can bring the change back
- [x] The client knows that something went wrong, and can try again
- [ ] Redis keeps a list of such clients
> Bad is only a lost change that was confirmed, because nobody notices it.
:::

## challenge: The way of a change

:::challenge aof-way

## next: How often should Redis ask for the disk?

Between `write()` and `fsync()` a change is in danger. How long this takes is your choice. The next lesson shows the three settings, and what each one costs.

## refs
- src: aof.c feedAppendOnlyFile | Adds a command to the buffer
- src: aof.c flushAppendOnlyFile | Calls write, and fsync if the setting says so
- src: server.c beforeSleep | Writes the log first and sends the answers after that
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | How the append-only file works
