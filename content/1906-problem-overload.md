---
title: Slow scripts, a full processor, a full network
minutes: 11
summary: If Redis really has too much to do, one of a few things is the cause. It can be a long script, many heavy commands, a full network or memory with holes. Each one leaves another trace in INFO and in the slow log.
versions: The same in Redis 7 and 8.
objectives:
- Tell four kinds of overload apart
- Stop a script that runs for too long
- Know what to look at first
concepts:
- Lua script
- Main thread
- Bandwidth
- Fragmentation
- Active defragmentation
- Slow log
---
## problem: The script that only wanted to clean up

A colleague writes a [[Lua script]] that deletes old entries. On the test server with 1,000 keys it takes 1 ms. On the real server with a million keys it takes 2 seconds.

It runs every ten minutes. And every ten minutes the whole shop stands still for 2 seconds.

## concept: A script is one single command

For Redis, a script is one command. While it runs, nobody else gets a turn, even if it calls 100,000 small commands inside.

It's like a customer at the bank who puts a box with 5,000 coins on the counter. Each coin is quick to count. But the line behind waits for all of them.

After 5 seconds, Redis begins to answer the others, but only with an error:

```text
BUSY Redis is busy running a script. You can only call SCRIPT KILL or SHUTDOWN NOSAVE.
```

`SCRIPT KILL` stops the script, but only if it hasn't changed any data yet. If it has, only `SHUTDOWN NOSAVE` is left. That stops the server and loses the changes since the last save. So don't let it come to this.

## example: Many short ones instead of a long one

We ran a script over a million keys on Redis 7.0.15. Another client sent `GET` all the time:

| | Time in total | Its slowest `GET` |
|---|---|---|
| One script for all keys | 1,959 ms | 1,959 ms |
| 1,000 scripts for 1,000 keys each | 1,595 ms | 8.5 ms |

The short ones were even a bit quicker in total. So give your script a start and an end, and call it again and again from your program.

## visual: Script or network?

:::lab incident overload

1. Press `INFO stats`. Multiply `instantaneous_output_kbps` by 8 in your head. The line has 1 Gbit/s, so 1,000,000 kilobits.
2. Press `SLOWLOG GET 3` and `redis-cli --bigkeys`. Choose the cause and "Compress the big value".
3. Press "Next incident". Which of the two commands shows the cause now?

:::reveal What you should see
1. About 122,000 × 8 = 977,000. The line is full.
2. The slow log is empty. But there is a text of almost 2 MB that is read 90 times in a second. After compressing, everything is quick again.
3. The slow log. `EVAL` runs for 140 ms or longer, and the network is almost free. Cut the script into many short ones.
:::

## concept: Four kinds of overload

| What | The trace | What helps |
|---|---|---|
| **Long scripts and commands** | Entries in the slow log, pauses again and again | [Cut them into steps](/learn/loop-long-jobs) |
| **Too many commands** | One core at 100%, empty slow log | Pipelines, copies in the program, more servers |
| **Full network** | `instantaneous_output_kbps` near the limit, processor almost free | [Smaller answers](/learn/net-large-replies), a faster line |
| **Memory with holes** | `mem_fragmentation_ratio` far above 1.5, and memory that Redis doesn't use | [Close the holes](/learn/memory-defrag) |

The last one needs a word. If you delete many small values, holes stay in the memory. This is called [[fragmentation]]. Redis then needs much more memory than its data. [Module 10](/learn/memory-fragmentation) explains it. It makes Redis slow only in one case: when the computer has no free memory left and starts to use [[swap]].

## application: Heavy commands in daily life

Some commands are fine in the test and heavy in real life:

- **`KEYS`**: never on a real server. Use `SCAN`.
- **`SORT`, `SUNION`, `ZUNIONSTORE`** over big data: calculate the result once in a minute and save it. Or ask a replica.
- **`LRANGE 0 -1`, `SMEMBERS`, `HGETALL`**: only if you know that the key stays small.
- **`FLUSHALL`**: use `FLUSHALL ASYNC`.
- **Scripts with a loop**: only with a fixed upper limit for the loop.

You can also forbid commands. With `ACL SETUSER shop -keys -flushall`, the user `shop` can't call them any more, not even by mistake.

:::note trap
"The processor is at 25%" can mean "Redis is full". On a computer with 4 cores, one full core shows up as 25%. Always look at the single core, for example with `top` and then the key 1.
:::

## performance: One more server, or one more week?

Before you buy a bigger server, look at the list of commands. Often one of them uses most of the time. In [Module 18](/learn/perf-slowlog) you calculated how much each command costs. A better command is often quicker to get than a new server, and it costs nothing.

## internals: When Redis says BUSY

This part is for people who like to read code. You don't need it for the questions.

- While a script runs, `scriptInterrupt()` in `script.c` looks at the clock now and then. After `busy-reply-threshold`, 5,000 ms, it sets the state "too slow".
- From then on, `processEventsWhileBlocked()` in `networking.c` accepts commands from others in small breaks. `processCommand()` answers them with `BUSY`.
- `scriptKill()` checks whether the script has written anything. If so, it refuses.

## check: Check yourself

:::quiz
? A script calls 100,000 quick GET commands. How often do other clients get a turn in between?
- [x] Never
- [ ] After each GET
- [ ] After every 1,000 GETs
> For Redis, the whole script is one command.
? The processor is almost free, the slow log is empty, and Redis sends 120,000 KB in a second over 1 Gbit/s. What is wrong?
- [ ] A long script
- [x] The network is full
- [ ] Memory with holes
> 125,000 KB in a second is the most that fits on this line.
? A script has already changed data and doesn't end. What does SCRIPT KILL do?
- [ ] It takes the changes back and stops the script
- [ ] It stops the script and keeps the changes
- [x] It refuses
> Redis doesn't leave a change half done. Then only SHUTDOWN NOSAVE is left.
:::

## challenge: Read the traces

:::challenge read-traces

## next: Everything together

You now know the usual accidents one by one. In the last lesson of this module you get a call in the middle of the night and don't know which one it is.

## refs
- src: script.c scriptInterrupt | Looks at the clock while a script runs
- src: script.c scriptKill | Stops a script, if it hasn't written
- src: networking.c processEventsWhileBlocked | Answers others in small breaks
- src: redis.conf busy-reply-threshold | After 5 seconds
- doc: https://redis.io/docs/latest/develop/programmability/eval-intro/ | Lua scripts
- doc: https://redis.io/docs/latest/commands/script-kill/ | SCRIPT KILL
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/security/acl/ | Forbid commands with ACL
