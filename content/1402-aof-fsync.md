---
title: "How often to the disk? The setting appendfsync"
minutes: 12
summary: The setting appendfsync decides when Redis asks Linux to put the log on the disk. With always, no confirmed change is lost, but clients wait for the disk. With everysec, a power cut costs about one second. This is the default, and it is right for almost everything.
versions: The three values are the same in every version. WAITAOF, which waits for the disk after a single change, came with Redis 7.2.
objectives:
- Say what each value of appendfsync promises
- Explain why always is not as slow as it sounds
- Notice that a disk is too slow
concepts:
- appendfsync
- fsync
- Page cache
- Event loop
- Confirmed change
- Background thread
---
## problem: Safe or fast?

Every `fsync()` makes Redis wait until the disk is done. The disk is much slower than memory. If Redis waits after every change, it is safe but slow. If it never waits, it is fast, but a power cut destroys everything that is still in the [[page cache]].

How much do you want to lose, and how long do you want to wait?

## concept: Three values

The setting `appendfsync` says when Redis calls `fsync()`:

- `always`: before it answers the clients.
- `everysec`: about once a second, in the background. This is the default.
- `no`: never. Linux decides when it writes to the disk. On Linux this usually happens within 30 seconds.

Think of the letters at the reception again. With `always` you go to the post office with each letter and wait for the receipt. With `everysec` a messenger goes once in a while and takes everything along. With `no` you leave it to the building when somebody goes.

| Value | The Redis process is killed | The power is cut |
|---|---|---|
| `always` | No confirmed change is lost | No confirmed change is lost |
| `everysec` | No confirmed change is lost | About one second is lost, at most two |
| `no` | No confirmed change is lost | Often up to 30 seconds are lost |

You can change the value while Redis is running: `CONFIG SET appendfsync always`.

## visual: Compare the three

:::lab aof

1. Choose "always: before every answer". Press "Add 1 (INCR hits)" three times and "Let 0.1 s pass". Then press "Cut the power". Is a confirmed change lost?
2. Press "Reset" and choose "everysec: once a second". Do the same.
3. Press "Reset" and choose "no". Add 1 three times, press "Let 1 s pass" five times and cut the power.

:::reveal What you should see
1. No. The three changes were on the disk before the answers were sent.
2. Yes, three confirmed changes are lost. They were still in the page cache.
3. Also three, although five seconds are over. Nobody asked Linux to hurry.
:::

:::note simulation
The lab shows when Redis calls `write()` and `fsync()`. A real disk can cause extra trouble. Some disks have their own small memory and say "done" before the data is really safe. Some virtual machines and network disks do this too.
:::

## example: One fsync for 50 clients

`always` sounds terribly slow. But one `fsync()` can serve many clients.

In each turn of its [[event loop]], Redis runs all commands that have arrived. Then it writes them together, calls `fsync()` once, and sends all the answers. If 50 commands arrive together, that is one `fsync()` and not 50.

We measured this on a test server with a quick disk:

| | `always` | `everysec` |
|---|---|---|
| 1 client | 7,000 changes in a second | 30,000 |
| 50 clients | 76,000 changes in a second | 131,000 |

With one client, each change needs its own `fsync()`. With 50 clients, they share it. On a slow disk, the numbers with `always` are much lower. So measure your own.

## concept: When the disk is slow

With `everysec`, a [[background thread]] calls `fsync()`, so the main thread doesn't wait for it. But there is one problem on Linux. While an `fsync()` for a file is running, a `write()` to the same file may have to wait too. Then the main thread would stop.

So Redis looks first. If the last `fsync()` is still running, Redis keeps the new changes in its buffer for up to two seconds. After that it calls `write()` anyway, and counts this in `aof_delayed_fsync`. You find this number in `INFO persistence`. If it goes up again and again, your disk is too slow.

## application: Which value should you choose?

- **`everysec`** is right for almost everything.
- **`always`** is for data where no confirmed change may be lost. It works best with many clients and a quick disk.
- **`no`** is only useful if you can lose the last half a minute after a power cut.

**Only one change is important?** Then keep `everysec`, and send `WAITAOF 1 0 1000` after this change. Redis answers as soon as the change is on its disk, or after 1,000 milliseconds. This command came with Redis 7.2.

## internals: Two exceptions

This part is for people who like to read code. You don't need it for the questions.

A killed process normally loses no confirmed change. There are two exceptions, and neither of them exists with `always`:

- With `everysec` and a disk that is too slow, Redis keeps changes in the buffer for up to two seconds, as you read above. In that time it does send answers.
- If you have turned on [[I/O threads]], which help with the network, one of them can send an answer a tiny moment before the `write()`.

`flushAppendOnlyFile()` in `aof.c` decides all this. With `everysec` it hands the `fsync()` to a background thread, in `aof_background_fsync()`.

## check: Check yourself

:::quiz
? The setting is everysec, and the power is cut. How much is lost in a normal case?
- [ ] Nothing
- [x] About the last second
- [ ] Everything since the last snapshot
> Redis asks for the disk about once a second. What came after that is only in memory.
? With always, 50 commands from 50 clients arrive at the same moment. Why doesn't Redis need 50 fsync calls?
- [ ] It only saves the last of the 50
- [x] It writes all 50 together, calls fsync once and then sends all the answers
- [ ] The disk ignores most of the calls
> All commands from one turn of the event loop share one fsync. All 50 clients wait for it.
? The number `aof_delayed_fsync` goes up all the time. What does this tell you?
- [ ] Many changes were lost
- [ ] The log is damaged
- [x] The disk is too slow for your changes
> Redis counts here how often it had to write although the last fsync was still running.
:::

## challenge: Which changes survive?

:::challenge aof-power

## next: What is in the log?

The log holds every change. But if you open it, you don't always find the command that you sent. The next lesson shows why.

## refs
- src: aof.c flushAppendOnlyFile | Decides when to call fsync
- src: aof.c aof_background_fsync | The fsync once a second
- src: redis.conf appendfsync | The three values, and what they mean
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | How safe is the append-only file?
- doc: https://redis.io/docs/latest/commands/waitaof/ | WAITAOF: wait until a change is on the disk
