---
title: What is full first?
minutes: 11
summary: A Redis server has three limits, its memory, its main thread and its network. Calculate for each one how many primaries you need, and take the largest number. Use the values of your busiest hour, and leave room for a bad day.
versions: The same in every version. The names of the fields come from Redis 8.12.
objectives:
- Find the resource that is full first
- Calculate how many primaries you need
- Read the right numbers from INFO
concepts:
- Main thread
- Shard
- Fork
- Copy-on-write
- Bandwidth
---
## problem: Three new servers, and nothing got faster

The shop became slow, and the team bought three more servers. Afterwards it was exactly as slow.

The reason: the front page read one value of 2 MB on every visit. The **network** of one server was full. Nobody had looked.

## concept: Three limits

Think of a kitchen. It can be too small for all the food. The cook can be too slow. Or the door can be too narrow for the waiters. A bigger fridge doesn't help if the door is the problem.

1. **Memory** is the fridge. It holds your data, and [what each key needs in addition](/learn/memory-key-cost). And it needs free room: during a snapshot, every part that changes exists twice for a while. That's [[copy-on-write]].
2. **The [[main thread]]** is the cook. It runs one command after another.
3. **The network** is the door. Multiply the number of answers by their size.

## example: The calculation

A program has these numbers in its busiest hour:

- 40 GB of data, and half as much again should stay free
- 260,000 commands in a second
- 1,000 bytes for each answer

One server has 32 GB for Redis. In your own test, its main thread did 100,000 of your commands in a second. Its network carries 10 Gbit in a second.

```text
memory:      40 x 1.5 = 60 GB       60 / 32          = 1.9   ->  2 primaries
main thread: 260,000                260,000 / 100,000 = 2.6   ->  3 primaries
network:     260,000 x 1,000 bytes = 2.1 Gbit   2.1 / 10 = 0.2   ->  1 primary
```

**The largest number counts:** 3 primaries. Here the main thread decides.

If you need more than one, use at least three. [A cluster needs a majority](/learn/cluster-coverage).

## visual: Fill it up

:::lab growth capacity

1. What is full first at the start? Set "Free memory on top of the data" to 0%. It gets better, but does it fit? And what have you given up?
2. Press "Reset", and "Twice as many primaries". Then press "Everything doubles".
3. Press "Reset". Set "Primaries" to 2, "Its network" to 1 Gbit/s, and "Size of one value" to 5,000 B. What is full now?
4. Press "Reset". Set "Primaries" to 4 and "Data" to 1 GB. How full is the memory now? What are you paying for?

:::reveal What you should see
1. The memory needs 188%. With 0% it's still 125%, so it doesn't fit. And now there's no room for a snapshot or for growing.
2. 2 primaries are enough for today. After everything has doubled, you are back at 188%.
3. The network, with 120%. Smaller values would be the cheapest solution.
4. 1%. You pay for eight servers, and one would be enough.
:::

## application: Where the numbers come from

Use your busiest hour, not the average of a day. All of these are in the answer of `INFO`:

| Question | Field |
|---|---|
| How much memory at the busiest moment? | `used_memory_peak` |
| How many commands in a second? | `instantaneous_ops_per_sec` |
| How much goes out? | `instantaneous_output_kbps`, in kilobytes a second |
| How busy is the main thread? | `used_cpu_user_main_thread` and `used_cpu_sys_main_thread` |

The last two are seconds since the start. Read them twice, ten seconds apart, and add both. Did they grow by 7 seconds? Then the thread was 70% busy.

**What can your main thread do?** Nobody can tell you, because it depends on your commands. A `GET` is much quicker than a `ZRANGE` over a long list. [Measure it](/learn/perf-benchmark) with your own mix.

## application: Leave room for a bad day

- **Set `maxmemory`,** well below the memory of the computer. Otherwise the operating system may stop Redis when the memory is full.
- **One server less.** If replicas answer reads, the others must be able to do it alone when one is missing.
- **Moving slots needs power too.** If you begin at 95%, it makes everything worse. Begin at 70%.

## concept: First the cheap things

- **Memory full?** Shorter TTLs, shorter names, [small hashes](/learn/hashes-small).
- **Main thread full?** Look at the [slow log](/learn/perf-slowlog), and use [pipelining](/learn/net-pipelining).
- **Network full?** Don't read a value of 2 MB if you need one field. Compress big texts.

One afternoon of this often saves a server.

## internals: Where Redis writes these numbers

This part is for people who like to read code. You don't need it for the questions.

`genRedisInfoString()` in `server.c` puts the whole answer of `INFO` together. The values with `instantaneous` in their name are averages. Redis measures ten times in a second and keeps the last 16 values. So they show about the last one and a half seconds.

## check: Check yourself

:::quiz
? The memory needs 3 primaries, the main thread 7 and the network 2. How many do you need?
- [ ] 3
- [x] 7
- [ ] 12
> All limits must hold at the same time. So the largest number counts.
? 24 GB of data on a computer with 32 GB. There are many changes, and a snapshot every hour. What can happen?
- [ ] Nothing, 8 GB are free
- [x] During the snapshot, the memory can get full
- [ ] The snapshot gets too big for the disk
> Everything that changes during the snapshot exists twice for a while.
? The two CPU fields together grow by 9 seconds in 10 seconds. What does that tell you?
- [ ] The computer has 9 busy processors
- [ ] Redis is almost idle
- [x] The main thread is 90% busy
> 9 of 10 seconds it had something to do. There's hardly any room left.
:::

## challenge: How many primaries?

:::challenge shard-count

## next: You already have replicas

They cost money, and most of the time they only wait. Can't they do some of the work?

## refs
- src: server.c genRedisInfoString | All the numbers of INFO
- src: server.c getInstantaneousMetric | The average of the last values
- src: redis.conf maxmemory | Without it, there is no limit
- doc: https://redis.io/docs/latest/commands/info/ | INFO
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/admin/ | Advice for running a server
