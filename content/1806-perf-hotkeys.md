---
title: Find the keys that cost the most
minutes: 11
summary: HOTKEYS lists the keys that use the most processor time or network. INFO keysizes shows how many big keys there are, without a search. On older servers, redis-cli can look for both with --hotkeys and --bigkeys.
versions: HOTKEYS came with Redis 8.6 and INFO keysizes with 8.0. redis-cli --bigkeys and --hotkeys work on older servers too.
objectives:
- Run HOTKEYS and read the answer
- Read a line of INFO keysizes
- Choose a tool that works with your version
concepts:
- Hot key
- Big key
- Sample
- LFU
- Main thread
---
## problem: Four million keys, and one is the problem

`INFO commandstats` says that `GET` uses 70% of the time. You have four million keys. Which of them is it?

The slow log doesn't help. Each `GET` is quick. There are just very many of them for the same key.

## concept: Hot keys and big keys

Two kinds of keys cause trouble:

- **A [[hot key]]** is used very often. Think of the one coffee machine that the whole office uses.
- **A [[big key]]** holds very much data. Think of a cupboard that you can only move with four people.

A key can be both, and then it hurts twice. To find them, you need two different questions: "Which key is used most?" and "Which key is biggest?"

## example: HOTKEYS

Since Redis 8.6, Redis can keep a list itself. You start a measurement, wait, and read the result:

```redis
HOTKEYS START METRICS 1 CPU DURATION 60    # measure processor time for 60 seconds
HOTKEYS GET                                # the ten keys that cost the most
HOTKEYS RESET                              # throw the result away
```

| Word | What it does |
|---|---|
| `METRICS 1 CPU` | Counts processor time |
| `METRICS 1 NET` | Counts bytes on the network |
| `METRICS 2 CPU NET` | Counts both |
| `COUNT 10` | How many keys you want, at most 64 |
| `DURATION 60` | Stops after 60 seconds. Without it, you have to send `HOTKEYS STOP` |
| `SAMPLE 100` | Looks only at about 1 of 100 commands. That is less work for Redis |

If a command uses several keys, such as `MGET`, Redis shares the time equally between them.

## visual: Who uses the time?

In the lab, 200 products are read very unequally. And there is one big key, `catalog:all`.

:::lab workload hotkeys

1. Look at the first line of the list. How often is this key read, and how much of the time does it cost?
2. Choose `METRICS 1 NET`.
3. Go back to `CPU`, and set `SAMPLE` to 100. Press "Measure again" a few times.
4. Set `SAMPLE` to 1, choose "No big key", and move the first slider to 0.

:::reveal What you should see
1. Only 1 of 1,000 commands reads `catalog:all`. But it costs most of the time, because each read takes 8 ms.
2. The same key is first again. A big answer costs time and network.
3. The numbers are about a hundred times smaller, and sometimes a key is missing. With few commands, chance plays a big role.
4. All keys are about the same. Then there is no hot key, and the list doesn't tell you anything.
:::

## concept: How big are my keys?

`INFO keysizes` answers without looking through the keys. Redis keeps this table up to date all the time:

```text
db0_distrib_strings_sizes:32=9,64=14,128=22,256=51,512=104
db0_distrib_hashes_items:32K=1
```

Read it like this: `256=51` means that 51 strings have 256 to 511 bytes. `32K=1` means that one hash has between 32,768 and 65,535 fields.

So you see at once whether a very big key exists. You don't see its name. For that, use `redis-cli --bigkeys`.

## application: Which tool for which version?

| Question | Redis 8.6 and newer | Older versions |
|---|---|---|
| Which key costs the most time? | `HOTKEYS START METRICS 1 CPU` | `redis-cli --hotkeys` |
| Which key uses the network? | `HOTKEYS START METRICS 1 NET` | Measure it in your program |
| Are there big keys? | `INFO keysizes` | `redis-cli --bigkeys` |
| What are their names? | `redis-cli --bigkeys` or `--memkeys` | the same |
| How big is this one? | `MEMORY USAGE key` | the same |

`redis-cli --hotkeys` works only if the setting `maxmemory-policy` has an [[LFU]] value, for example `allkeys-lfu`. Otherwise Redis doesn't count how often a key is used.

What to do with the keys that you find? That is the subject of the next module.

## performance: Measuring costs something, too

During a measurement, Redis has extra work for each command. So measure for a minute while the problem is there, and not all day. On a very busy server, use `SAMPLE 10` or `SAMPLE 100`. Then multiply the numbers again.

In a [[cluster]], each server knows only its own keys. Measure on each of them.

## internals: A list that forgets the unimportant

This part is for people who like to read code. You don't need it for the questions.

Counting four million keys would need a lot of memory. So Redis uses a trick. It keeps a small table with room for about ten times as many keys as you asked for. Keys that come often push the rare ones out. This is called a Cuckoo Heavy Keeper, and it is in `chk.c`.

`hotkeyStatsUpdateCurrentCmd()` in `hotkeys.c` shares the time of a command between its keys. For keys that stand out clearly, the result is very good. At the end of the list, the order can be wrong.

:::note source
We had no server with 8.6 or newer for a test. What stands here about `HOTKEYS` and `keysizes` comes from the documentation and the source code of 8.12.2.
:::

## check: Check yourself

:::quiz
? A key is read 50,000 times in a second, and each read takes 1 µs. Is it in the slow log?
- [ ] Yes, because it uses a lot of time
- [x] No, each single command is quick
- [ ] Only with HOTKEYS
> The slow log looks at one command at a time. HOTKEYS adds up the time for each key.
? What does `db0_distrib_lists_items:1K=3` mean?
- [ ] Three lists with exactly 1,000 elements
- [x] Three lists with 1,024 to 2,047 elements
- [ ] Lists that need 1 KB of memory
> The table counts elements, and each place goes up to the next power of two.
? You measured with SAMPLE 20, and a key shows 10,000 µs. How much time did it really use?
- [ ] 500 µs
- [ ] 10,000 µs
- [x] About 200,000 µs
> Redis looked at only 1 of 20 commands. So multiply by 20.
:::

## challenge: Hot, big, or both?

:::challenge hot-or-big

## next: What to do with them

You can now find the slow command, the full line and the busy key. The next module shows typical accidents, and how to fix them.

## refs
- src: hotkeys.c hotkeysCommand | START, STOP, GET and RESET
- src: hotkeys.c hotkeyStatsUpdateCurrentCmd | Shares the time between the keys
- src: chk.c chkTopKUpdate | The small table with the busiest keys
- src: db.c kvsUpdateHistogram | Keeps INFO keysizes up to date
- doc: https://redis.io/docs/latest/commands/hotkeys/ | HOTKEYS
- doc: https://redis.io/docs/latest/commands/hotkeys-start/ | All options of HOTKEYS START
- doc: https://redis.io/docs/latest/commands/info/ | INFO keysizes
- doc: https://redis.io/docs/latest/develop/tools/cli/ | redis-cli --bigkeys and --hotkeys
