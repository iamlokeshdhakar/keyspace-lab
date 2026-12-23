---
title: "redis-benchmark: measure it right"
minutes: 12
summary: redis-benchmark comes with Redis and sends as many commands as it can. Its numbers are easy to misread. Without extra options it uses tiny values and one key, and often the test program itself is the slowest part. Test with your own commands, sizes and network.
versions: The option --threads came with Redis 6.0. The options on this page work the same in 7 and 8.
objectives:
- Run redis-benchmark with the options that fit your question
- Notice when the test program is the slowest part
- Avoid three common mistakes
concepts:
- Throughput
- Latency
- Pipelining
- Percentile
- Round trip
---
## problem: 110,000 on the laptop, 40,000 in real life

You run `redis-benchmark` on your laptop. It says 110,000 `GET` commands in a second. Your real server, with a better processor, has trouble at 40,000.

Nothing is broken. The test simply answered another question than yours.

## concept: What the program does

`redis-benchmark` opens 50 connections. Each one sends a command, waits for the answer and sends the next one. After 100,000 commands it stops and shows the numbers.

Think of a test drive on an empty, straight road. The car reaches its top speed. That doesn't tell you how long you need to work on Monday morning.

| Option | What it changes | Without it |
|---|---|---|
| `-t get,set` | Which commands | a long list of commands |
| `-c 50` | Number of connections | 50 |
| `-n 100000` | Number of commands | 100,000 |
| `-d 3` | Size of a value in bytes | 3 |
| `-P 1` | Commands in one trip | 1, so no [[pipelining]] |
| `-r 1000000` | How many different keys | always the same one key |
| `--threads 4` | Threads of the test program | 1 |

## example: Read the result

This is a real result from Redis 7.0.15. The test program ran on the same computer, which has 4 cores:

```text
$ redis-benchmark -n 100000 -t get

  throughput summary: 111482.72 requests per second
  latency summary (msec):
          avg       min       p50       p95       p99       max
        0.232     0.048     0.231     0.287     0.375     2.151
```

Redis answered about 111,000 commands in a second. Half of them took at most 0.231 ms, and 99 of 100 at most 0.375 ms.

Now with other settings, all measured on the same computer:

| Settings | Commands in a second | p50 |
|---|---|---|
| 1 connection | 30,000 | 0.03 ms |
| 10 connections | 104,000 | 0.06 ms |
| 50 connections | 107,000 | 0.24 ms |
| 500 connections | 96,000 | 2.6 ms |
| 50 connections, 16 commands in one trip | 1,572,000 | 0.43 ms |
| 50 connections, `HGETALL` with 1,000 fields | 7,100 | 3.5 ms |

One server, and the result lies between 7,100 and 1,572,000. A number without its settings tells you nothing.

## visual: Turn the knobs

This benchmark is calculated. It shows the same pattern, and it also shows which part is full.

:::lab workload bench

1. Set "Connections" to 10, then 20, 50 and 200. When do more connections stop helping?
2. With 200 connections, look at p50. Then go back to 20.
3. Set the connections to 1 and choose 100 commands in one trip.
4. Set the connections to 50, one command in one trip, and values of 10 KB. What is full now?

:::reveal What you should see
1. Up to 20 connections, twice as many bring twice as much. At 50 the main thread is full, and 200 bring nothing more.
2. With 200 connections p50 is 1.3 ms, with 20 it is 208 µs. The rest is waiting in the line.
3. One connection with a pipeline reaches about 290,000 in a second. Without it, it was 4,800.
4. The network. The main thread is busy only 10% of the time.
:::

## concept: Three mistakes

**1. The test program is the slowest part.** We looked at both programs during the test with 50 connections. `redis-benchmark` used 100% of a core, and Redis only 73%. So the 107,000 are the limit of the test program, not of Redis. With `--threads 3`, the same server reached 148,000.

**2. `GET` without a value.** We ran `-t get -d 1000000` on an empty server, to test values of 1 MB. The result was as fast as with 3 bytes. Why? The test `get` doesn't write anything, so every answer was "nothing here". Use `-t set,get`, and check the size with `STRLEN key:__rand_int__`.

**3. One single key.** Without `-r`, all commands use the same key. A real server has millions, and most of them are not in the quick [[processor cache]].

## application: A good test

1. **Write down your question.** "Can this server handle 30,000 commands in a second, with p99 below 2 ms?"
2. **Use your own commands.** For example `redis-benchmark -r 1000000 HGET user:__rand_int__ name`.
3. **Use your own sizes,** connections and pipelines.
4. **Use a second computer** in the same network, as your program does.
5. **Look at the processor of the test program.** If one core is at 100%, add `--threads`.
6. **Test long enough.** A snapshot or a rewrite of the log should happen during the test.
7. **Never test on a server that others use.** The program takes all it can get, and it writes keys.

## internals: When does the clock run?

This part is for people who like to read code. You don't need it for the questions.

In `redis-benchmark.c`, `writeHandler()` starts the clock when a connection begins to send. `readHandler()` stops it when the first bytes of the answer arrive.

With `-P 16`, all 16 commands of a trip get the same time. So the times with a pipeline are times for the whole trip.

## check: Check yourself

:::quiz
? redis-benchmark uses 100% of a core, and Redis uses 60%. What did you measure?
- [ ] The limit of Redis
- [x] The limit of the test program
- [ ] The limit of the network
> Redis still had free time. Use --threads or a second computer for the test.
? You run `redis-benchmark -t get`. How many different keys does it read?
- [x] One
- [ ] 100,000
- [ ] 50, one for each connection
> Only with -r does the program choose from many keys.
? With 10 connections you get 104,000 commands in a second, with 500 you get 96,000. What do the extra connections do?
- [ ] They make Redis faster later
- [ ] They save memory
- [x] They wait in a line, so the times get longer
> The main thread or the test program was already full. More connections only make the line longer.
:::

## challenge: What does the test tell you?

:::challenge bench-mistakes

## next: What is full?

In the lab you saw that sometimes the main thread is full, and sometimes the network. The next lesson shows how to find out on a real server.

## refs
- src: redis-benchmark.c writeHandler | Starts the clock
- src: redis-benchmark.c readHandler | Stops the clock
- src: redis-benchmark.c showLatencyReport | Prints the summary
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/benchmarks/ | redis-benchmark
- doc: https://redis.io/docs/latest/develop/using-commands/pipelining/ | Pipelining
