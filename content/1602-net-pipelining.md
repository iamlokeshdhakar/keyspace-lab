---
title: Pipelining and round trips
minutes: 11
summary: A program that waits for each answer spends nearly all its time on waiting. With pipelining it sends many commands at once and reads the answers together. On the same computer we measured 30,000 commands in a second without it and 970,000 with 100 commands in one trip.
versions: Pipelining works in every version. Redis 8.8 and newer read up to 16 commands of a pipeline ahead and load their keys early.
objectives:
- Calculate how long many commands take with and without a pipeline
- Choose how many commands go into one trip
- Say when a pipeline doesn't help
concepts:
- Pipelining
- Round trip
- Output buffer
- Transaction
---
## problem: A fast server and a slow import

A script writes 100,000 keys, one `SET` after another. Redis needs about 1 microsecond for each. That is a tenth of a second for all of them.

But the script runs for 50 seconds. What takes so long?

## concept: The way is long, the work is short

After each command the script waits for the answer. The way to Redis and back takes 0.5 ms here. This is one [[round trip]].

You would never buy ten things in ten trips to the shop. You write a list and go once. [[Pipelining]] is this list: the program sends many commands without waiting, and then reads all the answers.

```text
one command in each trip:   100,000 trips × 0.5 ms = 50 s
100 commands in each trip:    1,000 trips × 0.5 ms = 0.5 s
```

Redis itself needs no setting for this. It always reads what has arrived, runs the commands in order and sends the answers in the same order.

## example: In your program

Nearly every library has a pipeline. In Python with redis-py it looks like this:

```python
pipe = r.pipeline(transaction=False)
for user_id in range(1, 101):
    pipe.get(f"user:{user_id}")
names = pipe.execute()          # one trip, 100 answers
```

`names` holds the 100 answers, in the order of the commands.

If all commands do the same thing, one command with many values is even better: `MGET` for many keys, `HSET` with many fields, `SADD` with many members. Redis then has fewer commands to read.

## visual: Count the trips

:::lab network pipeline

1. There is one command in each trip. How much of the time is spent on the way?
2. Choose 10 commands in one trip, and then 100.
3. Now choose 1,000. Does it still get ten times as fast?
4. Go back to 1 command and choose "Another continent".

:::reveal What you should see
1. 1,000 commands take 501 ms, and about 100% of it is the way.
2. 51 ms and then 6 ms. Ten times as many commands in one trip are nearly ten times as fast.
3. No, it is 1.5 ms, only four times as fast. Now Redis itself needs most of the time.
4. 80 seconds for only 1,000 commands. The farther away the server, the more a pipeline helps.
:::

## performance: Measured on a real server

These numbers are measured, not calculated. We ran `redis-benchmark` with one client and `SET` on Redis 7.0.15. Client and server were on the same computer with 4 cores.

| Commands in one trip | Commands in a second |
|---|---|
| 1 | 30,000 |
| 10 | 235,000 |
| 50 | 754,000 |
| 100 | 970,000 |
| 500 | 1,517,000 |

Look at the first line. There is no network at all, and still a pipeline helps a lot. Why?

Each trip also costs work in the operating system. Redis has to be woken up, has to read from the [[socket]] and has to write to it. With 100 commands in one trip, it reads once and writes once for all of them.

With 500 commands in one trip instead of 100, you send five times as many at once. But Redis runs only about half as many more in a second. More and more of the time is the work itself.

## concept: How many commands in one trip?

A pipeline has a price. Redis keeps the answers in memory until it can send them. If a script sends a million `GET` commands and reads no answer, Redis has to hold a million answers.

So cut the work into parts: send 100 to 1,000 commands, read their answers, and send the next ones. Many libraries do this for you.

:::note trap
A pipeline is not a [[transaction]]. Commands of other clients can run in between. If one command fails, the others still run. If all commands have to belong together, use `MULTI` and `EXEC` or a script.
:::

## application: When it helps, and when it doesn't

- **Import and export:** always. `redis-cli --pipe` reads a file with commands and sends them this way.
- **A page that needs 50 values:** get them in one trip instead of 50.
- **The second command needs the first answer:** a pipeline can't help. A [[Lua script]] can, because it runs inside Redis.
- **Slow commands:** a pipeline makes the way shorter, not the work.
- **A cluster:** the keys are on different servers. The library makes one pipeline for each server.

## internals: One read, one write

This part is for people who like to read code. You don't need it for the questions.

`readQueryFromClient()` reads up to 16 KB at once, and that can be many commands. `processInputBuffer()` runs them one after another. Each command puts its answer into the output buffer. Nothing is sent yet.

Before the event loop waits again, `handleClientsWithPendingWrites()` sends everything that has come together.

In Redis 8.8 and newer, Redis reads up to 16 commands ahead. The setting is called `lookahead`. Redis then loads the memory of their keys early, so the commands wait less for the memory.

## check: Check yourself

:::quiz
? What does a pipeline save?
- [x] The waiting between the commands
- [ ] The memory for the answers
- [ ] The work of each command
> Redis still runs every command. Only the trips become fewer.
? A pipeline has 100 commands, and number 50 fails. What happens to the others?
- [ ] Redis takes the first 49 back
- [ ] Redis stops and doesn't run the last 50
- [x] They all run
> A pipeline only sends commands together. It doesn't tie them together as a transaction does.
? Why shouldn't you send a million commands before you read an answer?
- [ ] Redis allows only 1,000 commands in a pipeline
- [x] Redis has to keep all the answers in memory until you read them
- [ ] The answers come back in the wrong order
> The answers wait in the output buffer. 100 to 1,000 commands in one trip are enough.
:::

## challenge: Plan an import

:::challenge pipeline-trips

## next: When the answer itself is big

So far, the answers were tiny. The next lesson shows what happens when one answer has megabytes.

## refs
- src: networking.c readQueryFromClient | One read can bring many commands
- src: networking.c processInputBuffer | Runs every complete command
- src: networking.c handleClientsWithPendingWrites | Sends the answers together
- src: redis.conf lookahead | How many commands Redis reads ahead
- doc: https://redis.io/docs/latest/develop/using-commands/pipelining/ | Pipelining
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/benchmarks/ | How fast is Redis?
