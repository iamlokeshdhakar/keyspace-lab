---
title: "What is full: processor, memory or network?"
minutes: 11
summary: A slow Redis has one part that is full. It can be the main thread, the network, the memory, or simply the way between program and server. Each needs another solution. A few numbers from INFO and top tell you which one it is.
versions: The times of the event loop in INFO stats came with Redis 7.2.
objectives:
- Name the four usual limits
- Find the full part with a few numbers
- Choose the solution that fits
concepts:
- Main thread
- Bandwidth
- Round trip
- Processor cache
- Swap
- O(n)
---
## problem: The new server didn't help

A team moves Redis to a server with 32 cores instead of 4. It costs five times as much. The requests are exactly as slow as before.

They bought more of something that was not missing.

## concept: The narrowest part decides

Water runs through a pipe with a narrow piece in the middle. A wider pipe before or after it changes nothing. You have to find the narrow piece. For Redis there are four usual ones:

| What is full | What it looks like | What helps |
|---|---|---|
| **The main thread** | One core at 100% | Quicker commands, pipelines, [I/O threads](/learn/loop-io-threads), a faster core, more servers |
| **The network** | Many MB in a second, processor nearly free | Smaller values, compressing, a faster line |
| **The memory** | The computer uses [[swap]], or Redis deletes many keys | More memory, smaller data |
| **The way** | Nothing is full, but each request takes long | Pipelines, a server close by, a copy in the program |

32 cores don't help if one main thread is full. A faster core would.

## example: Two commands, two limits

We measured how long commands run inside Redis 7.0.15, with `INFO commandstats`:

| Command | Time inside Redis |
|---|---|
| `GET`, small value | 0.2 µs |
| `ZADD`, 10,000 members | 0.5 µs |
| `ZRANGE`, 100 members | 4.4 µs |
| `HGETALL`, 1,000 fields | 94 µs |

But one `GET` cost the main thread about 6.5 µs in total. So 97% of that time was not the command. It was receiving and sending in the operating system. That's why a pipeline helps so much with small commands: it shares this work.

For `HGETALL` it's the other way round. 94 of about 100 µs are the command itself. A pipeline won't make it quicker. You need a smaller hash or `HMGET`.

## visual: Find the full part

:::lab workload bench

Set "Connections" to 50 for all steps.

1. Leave `GET`. Which bar is red? Try "Processor of the server: twice as fast".
2. Go back to "normal". Choose `HGETALL, 1,000 fields`. What is full? Then choose 10 Gbit/s.
3. Choose `GET` again and move "The way there and back" to 2,000 µs.

:::reveal What you should see
1. The main thread. With a faster processor, about 239,000 commands fit in a second instead of 148,000.
2. First the network: 6,200 answers of 20 KB fill 1 Gbit/s. With 10 Gbit/s, the main thread is full at about 10,000.
3. Nothing is full, and still you get only 25,000 commands in a second. The connections wait for the way.
:::

## application: Look at your server

**1. The main thread.** On Linux, `top -H` shows each thread. Is `redis-server` near 100%? Then ask `INFO stats` what it does:

```text
eventloop_duration_sum:600000000
eventloop_duration_cmd_sum:90000000
```

The second number is the part for commands. Here it is 15%, so the network work takes most of the time. If it is near 100%, look for slow commands.

**2. The network.** Look at `instantaneous_input_kbps` and `instantaneous_output_kbps` in `INFO stats`. They count kilobytes in a second. 125,000 are a full line with 1 Gbit/s.

**3. The memory.** `INFO memory` shows `used_memory` and `maxmemory`, and `evicted_keys` in `INFO stats` counts deleted keys. If the computer uses swap, every command can take milliseconds. Redis must never need swap.

**4. The way.** From the computer of your program, run `redis-cli -h server --latency`. This sends one `PING` after another. If it shows 1.5 ms on average and Redis isn't busy, the way is the problem.

:::note trap
Also check the program that asks Redis. A slow program looks like a slow Redis, because it reads the answers late. If only one of ten programs is slow, it isn't Redis.
:::

## performance: Memory can be slow without being full

A processor reads from its [[processor cache]] in a few nanoseconds, and from normal memory in about 100. With a few thousand keys, everything is in the cache. With a hundred million keys, nearly every `GET` has to go to the memory several times.

So a test with one key is always a bit too fast. Big values make it worse: Redis copies them, and they push other data out of the cache.

## internals: Where the numbers come from

This part is for people who like to read code. You don't need it for the questions.

- `afterSleep()` and `beforeSleep()` in `server.c` mark the start and the end of one turn. From this Redis calculates `eventloop_duration_sum`.
- `trackInstantaneousMetric()` takes a sample ten times in a second. `getInstantaneousMetric()` calculates the average of the last 16.

So the numbers with `instantaneous` in their name show about the last 1.6 seconds. A short peak a minute ago is no longer in there.

## check: Check yourself

:::quiz
? redis-server uses one core at 100%, and seven cores are free. What doesn't help?
- [ ] Quicker commands
- [ ] Commands sent in pipelines
- [x] A server with more cores of the same speed
> The main thread can use only one core. More of them don't make it faster.
? Redis sends 120,000 KB in a second over a line with 1 Gbit/s, and the processor is at 20%. What do you do?
- [x] Make the values smaller or get a faster line
- [ ] Turn on I/O threads
- [ ] Add more connections
> 125,000 KB in a second is the most that fits. The network is full.
? Nothing is full, but each request takes 2 ms. redis-cli --latency shows 1.9 ms. What is it?
- [ ] A slow command
- [x] The way between program and server
- [ ] Too little memory
> Even a PING needs 1.9 ms. Send more commands in one trip, or move the program closer.
:::

## challenge: Which limit is it?

:::challenge find-limit

## next: Look inside a running server

If the main thread is full of slow commands, you want to know which ones. Redis writes them down.

## refs
- src: server.c trackInstantaneousMetric | Ten samples in a second
- src: server.c getInstantaneousMetric | The average of the last 16 samples
- src: server.c beforeSleep | The end of one turn of the event loop
- doc: https://redis.io/docs/latest/commands/info/ | All numbers of INFO
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/ | Finding out why Redis is slow
- doc: https://redis.io/docs/latest/develop/tools/cli/ | redis-cli, and its option --latency
