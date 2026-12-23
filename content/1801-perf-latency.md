---
title: Latency, throughput and percentiles
minutes: 12
summary: Latency is how long one request takes. Throughput is how many requests are answered in a second. The two belong together, because a busy server lets requests wait. Look at p99 and not at the average, and leave the main thread some free time.
versions: INFO latencystats, which shows percentiles for each command, came with Redis 7.0.
objectives:
- Tell latency and throughput apart
- Explain why waiting times jump up long before 100%
- Notice when a test program hides the slow requests
concepts:
- Latency
- Throughput
- Median
- Percentile
- Head-of-line blocking
- Queue
---
## problem: 0.3 ms, and the customers complain

The diagram says that Redis answers in 0.3 ms on average. But customers write: "The checkout sometimes hangs for a moment."

Both are true. An average mixes a million quick answers with a few hundred slow ones. The customers remember the slow ones.

## concept: Two numbers that belong together

- **[[Latency]]** is how long one request takes. You measure it in milliseconds.
- **[[Throughput]]** is how many requests are answered in a second.

Think of a bakery with one person at the counter. Serving takes 30 seconds, so at most 120 customers fit in an hour. That is the throughput. How long you need depends on the line. That is the latency.

If only a few customers come, nobody waits. If 110 come in an hour, there is nearly always a line, although the counter still has some free time. Why? Customers don't come at even times. Sometimes three walk in together.

## example: The wall before 100%

Redis is the person at the counter. In this example each command takes 20 µs, so at most 50,000 fit in a second. The way through the network takes 100 µs. The lab calculated these numbers:

| Requests in a second | Main thread is busy | p50 | p99 |
|---|---|---|---|
| 20,000 | 40% | 120 µs | 170 µs |
| 40,000 | 80% | 147 µs | 313 µs |
| 45,000 | 90% | 182 µs | 521 µs |
| 47,000 | 94% | 230 µs | 871 µs |
| 50,000 | 100% | 2.2 ms | 3.8 ms, and it keeps growing |

From 40% to 80% almost nothing happens. Then the times shoot up. So a server that is busy 60% of the time is not half empty. It has the free time that it needs for busy moments.

`p50` is the [[median]]: half of the requests were quicker. `p99` means that 99 of 100 were at most this slow. [Module 17](/learn/loop-head-of-line) explains why you need p99.

## visual: Load one main thread

:::lab workload latency

1. Look at p50 and p99. Then move "Requests in a second" to 40,000 and to 47,000.
2. Press "Reset". Set "Slow commands" to 0.2%. Each takes 5 ms. Compare p50, the average and p99.
3. Now choose "A test program: it waits for each answer". Compare the two rows of the table.

:::reveal What you should see
1. p99 goes from 170 µs to 313 µs and then to 871 µs. p50 hardly moves.
2. p50 is still about 140 µs. The average is 2.7 ms, and p99 is 20 ms. Only 2 of 1,000 commands are slow, but many others wait behind them.
3. The test program says that p99 is 9.2 ms. For users it would have been 20 ms.
:::

## concept: Why a test program looks too good

Many test programs send a request, wait for the answer, and then send the next one. If Redis stops for 5 ms, the program simply waits. It has only one slow request in its list for each connection.

Real users don't wait for each other. During these 5 ms, a hundred new ones arrive, and all of them have to wait.

So the program leaves out the worst part, without wanting to. This is called "coordinated omission". Some test programs avoid it. They send at fixed times and measure from the planned moment.

## application: Three rules

- **Look at p99, or even p99.9.** If a page needs 50 answers from Redis, 4 of 10 pages meet at least one answer that is slower than p99.
- **Measure in your program,** not only in Redis. Redis sees how long a command runs. It doesn't see how long the command waited or how long it was on its way.
- **Leave free time.** Plan so that the main thread is busy at most 60 to 70% of the time in your busiest minute.

:::note trap
You can't add up percentiles or calculate their average. If one server has a p99 of 2 ms and another has 20 ms, the p99 of both together is not 11 ms. Collect all the times first.
:::

## internals: What Redis measures itself

This part is for people who like to read code. You don't need it for the questions.

`call()` in `server.c` looks at the clock before and after each command. `updateCommandLatencyHistogram()` puts the difference into a small table for this kind of command. `INFO latencystats` shows the result:

```text
latency_percentiles_usec_set:p50=1.003,p99=3.007,p99.9=20.095
```

So half of these `SET` commands ran for at most 1 µs. Your program still measures 200 µs or more, because the way and the waiting come on top.

## check: Check yourself

:::quiz
? The main thread is busy 50% of the time. Tomorrow twice as many requests come. What happens?
- [ ] Each request takes twice as long
- [x] The line gets longer and longer
- [ ] Nothing, there is enough room
> At 100% there is no free time left to shorten the line after a busy moment.
? Redis shows 3 µs as p99 for GET. Your program measures 4 ms. Which number is wrong?
- [ ] The one from Redis
- [ ] The one from your program
- [x] Neither
> Redis measures only how long the command runs. Your program also sees the waiting and the way.
? Why can a test program show a p99 that is too good?
- [x] It waits for an answer before it sends the next request
- [ ] It uses too many connections
- [ ] Percentiles are not exact
> While Redis is stuck, the program sends nothing. So the requests that would have waited are missing.
:::

## challenge: Average, p50 and p99

:::challenge read-percentiles

## next: Measure it yourself

Now you know which numbers to look at. Redis brings its own test program. The next lesson shows what it does, and where it fools you.

## refs
- src: server.c call | Looks at the clock before and after
- src: server.c updateCommandLatencyHistogram | One table for each command
- src: redis.conf latency-tracking-info-percentiles | Which percentiles INFO shows
- doc: https://redis.io/docs/latest/commands/info/ | INFO, and its part latencystats
- doc: https://redis.io/docs/latest/commands/latency-histogram/ | LATENCY HISTOGRAM
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/ | Finding out why Redis is slow
