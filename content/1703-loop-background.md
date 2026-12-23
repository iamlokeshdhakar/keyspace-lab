---
title: Jobs beside the main thread
minutes: 11
summary: The main thread runs all commands, but it can hand over some slow jobs. Three background threads close files, call fsync and free memory. A child process writes snapshots. UNLINK uses this, so deleting a million members stopped nobody in our test, while DEL took 163 ms.
versions: UNLINK and FLUSHALL ASYNC came with Redis 4.0. FLUSHALL SYNC came with 6.2.
objectives:
- Say who does which work inside Redis
- Explain what UNLINK does differently from DEL
- Decide which settings with the name lazyfree to turn on
concepts:
- Main thread
- Background thread
- Child process
- Fork
- fsync
- jemalloc
---
## problem: Deleting is slow, too

You delete an old set with a million members: `DEL big`. The answer is only `1`. But for 163 ms, Redis answers nobody.

Why does it take so long to throw something away?

## concept: Clear the table, wash up later

A million members are a million small pieces of memory. Redis has to give back each one.

Think of a restaurant. When guests leave, the waiter clears the table at once, so that new guests can sit down. The dishes go to the kitchen, and somebody else washes them.

`DEL` clears the table and washes everything first. `UNLINK` clears the table and hands the dishes to a [[background thread]]. For the clients, both do the same: the key is gone at once.

## concept: Who works in a Redis server?

| Who | What it does | Runs commands? |
|---|---|---|
| Main thread | Runs commands, and does small regular jobs | Yes, all of them |
| `bio_close_file` | Closes big files, which can be slow | No |
| `bio_aof` | Calls `fsync()` for the append-only file once a second | No |
| `bio_lazy_free` | Gives back the memory of big values | No |
| I/O threads, if you turn them on | Read commands and send answers | No |
| A child process, only sometimes | Writes a snapshot or a new append-only file | No |

You can see the threads on Linux with `top -H`. `bio` means "background input and output".

The first line is the reason for the sentence "Redis is single-threaded". The data belongs to the main thread. All the others work on things that nobody changes any more, or on bytes from the network.

## example: DEL and UNLINK, measured

We filled a set and a hash with a million entries each, on Redis 7.0.15 and a computer with 4 cores. Another client sent `GET` all the time.

| Command | Time of the command | The slowest `GET` of the other client |
|---|---|---|
| `DEL`, a set | 162 ms | 163 ms |
| `UNLINK`, a set | 0.1 ms | 0.5 ms |
| `DEL`, a hash | 203 ms | 203 ms |
| `UNLINK`, a hash | under 0.1 ms | 0.5 ms |

And where is the memory? Right after `UNLINK` it is still in use. Here is a smaller set with 100,000 members:

```text
> UNLINK big
> INFO memory
used_memory_human:7.03M
lazyfree_pending_objects:1        still to do
                                  (0.3 seconds later)
used_memory_human:1.02M
lazyfree_pending_objects:0        done
```

## visual: Hand the work over

:::lab event-loop line

1. Choose `Delete a set with a million members: DEL`. Send it, and press "100 ms later" twice. How long did the longest `GET` take?
2. Press "Reset", and do the same with `UNLINK`. Look at the background thread.

:::reveal What you should see
1. About 160 ms. The main thread was busy with giving back memory.
2. The command is done at once, and no `GET` waits. The background thread works for about 160 ms, but it stands in nobody's way.
:::

## application: Which settings help?

Redis also deletes keys on its own, for example when they expire. Five settings say how. In `redis.conf` all of them are `no`:

| Setting | When a key is deleted because |
|---|---|
| `lazyfree-lazy-expire` | its time is over |
| `lazyfree-lazy-eviction` | the memory is full |
| `lazyfree-lazy-server-del` | another command writes over it, for example `RENAME` or `SET` |
| `lazyfree-lazy-user-del` | you send `DEL`. Then it works like `UNLINK` |
| `lazyfree-lazy-user-flush` | you send `FLUSHALL` or `FLUSHDB` |

If you have big keys, set them to `yes`. It costs little: the memory comes back a moment later.

:::note trap
`UNLINK` makes deleting quick, not everything else. If you delete big keys faster than the background thread can free them, the memory goes down too slowly. Watch `lazyfree_pending_objects` in `INFO memory`.
:::

## performance: The helpers need a processor too

- **Give Redis at least two cores.** With only one, the background thread and the main thread take turns, and the main thread waits after all.
- **The child process isn't free.** The main thread has to make the copy itself. This [[fork]] took 16 ms for 1.4 GB in our test. [The lesson about snapshots](/learn/rdb-snapshots) tells you more.
- **Small values go the short way.** For values with up to 64 pieces, `UNLINK` frees the memory at once. Handing them over would take longer.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `bioInit()` in `bio.c` starts the three threads. `bioProcessBackgroundJobs()` is the loop in which each of them waits for work.
- `freeObjAsync()` in `lazyfree.c` decides. It asks `lazyfreeGetFreeEffort()` how many pieces a value has. If there are more than 64 and nobody else uses the value, it goes to the background thread.
- The main thread has already taken the key out of the table. So the background thread is the only one that still knows this value, and no [[lock]] is needed.

## check: Check yourself

:::quiz
? Right after UNLINK, another client asks for the key. What does it get?
- [ ] The old value, until the memory is free
- [x] Nothing, the key is gone at once
- [ ] An error
> Only the memory is given back later. The key itself disappears at once.
? Why can the background thread free a value without a lock?
- [x] The value is no longer in the table, so nobody else can reach it
- [ ] The main thread stops while it works
- [ ] Every value has its own thread
> The main thread hands over only what nobody uses any more.
? Which of these does a background thread do?
- [ ] Run a slow SUNION
- [ ] Run a Lua script
- [x] Call fsync for the append-only file
> Commands and scripts always run on the main thread.
:::

## challenge: Who does the work?

:::challenge who-does-it

## next: More hands for the network

The background threads take over slow jobs. There is one more kind of helper, for reading and sending. You have to turn it on yourself.

## refs
- src: bio.c bioInit | Starts the background threads
- src: bio.c bioProcessBackgroundJobs | Waits for work and does it
- src: lazyfree.c freeObjAsync | Hand it over, or do it at once?
- src: lazyfree.c lazyfreeGetFreeEffort | How many pieces has a value?
- src: redis.conf lazyfree-lazy-user-del | DEL works like UNLINK
- doc: https://redis.io/docs/latest/commands/unlink/ | UNLINK
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/ | Finding out why Redis is slow
