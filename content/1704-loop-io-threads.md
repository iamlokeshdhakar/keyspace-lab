---
title: "I/O threads: help with the network"
minutes: 14
summary: If you turn them on, I/O threads read the requests and send the answers, and the main thread only runs the commands. They make Redis quicker if the main thread spends most of its time on the network. They don't help if the commands themselves are slow.
versions: I/O threads exist since Redis 6.0. Redis 8.0 changed how they work. Before that they helped less, and reading needed a setting of its own. The setting io-threads-client-types is not in Redis 8.8 or older.
objectives:
- Say which work I/O threads take over, and which stays with the main thread
- Calculate how much I/O threads can help at best
- Decide whether to turn on I/O threads for a server
concepts:
- Processor core
- Main thread
- I/O threads
- Lock
- TLS
---
## problem: Redis is at its limit. What now?

Your Redis server uses one [[processor core]] at 100%. More requests come in than it can answer. The computer has eight cores, and seven of them have nothing to do.

Can Redis use them? That depends on what keeps the one core busy. If Redis spends its time on running commands, more threads won't help. If it spends its time on receiving and sending, they can help a lot.

## concept: Who does which work?

Think of a kitchen with one cook. More waiters can carry orders and plates, but only the cook cooks. If the cook spends half of the time carrying plates, waiters help. If the cook is busy at the stove all the time, they don't.

| Work | Who does it |
|---|---|
| Run commands and change the data | The [[main thread]] |
| Receive requests and send answers | The main thread, or I/O threads if you turn them on |

People say "Redis is single-threaded". They mean the first line of the table: two commands never run at the same time. I/O threads don't change that. I/O means input and output.

## example: How much can the helpers do?

Here are the times for one request on a busy server:

| Work | Time |
|---|---|
| Read the request | 8 µs |
| Run the command | 2 µs |
| Send the answer | 8 µs |
| **Together** | **18 µs** |

If the main thread does everything, it can handle one request every 18 µs. A second has 1,000,000 µs, so that is 1,000,000 / 18, or about 55,600 requests per second.

If helpers do the reading and the sending, the main thread only needs 2 µs per request. The limit of the main thread rises to 1,000,000 / 2 = 500,000 per second. In practice you get less, because the helpers have a limit too, and handing over the work also takes time.

Now a server with slow commands: 1 µs to read, 60 µs to run, 1 µs to send. That is 62 µs, about 16,000 requests per second. With helpers it is 60 µs, about 16,700. Nobody notices the difference.

## experiment: Give work to the helpers

:::lab event-loop threads

1. Leave "Threads (io-threads)" at 1. Look at "Requests per second in this model" and at the time the main thread is busy.
2. Set it to 4. What happens to both numbers, and to p50?
3. Now turn the situation around. Set "Time to read one request" and "Time to send one reply" to 1 µs. Set "Time to run one command" to 60 µs. Compare 1 thread with 4 threads.

:::reveal What you should see
1. About 54,000 requests per second. The main thread is busy 98% of the time, and p50 is 590 µs.
2. About 206,000 requests per second, almost four times as many. The main thread is busy only 41% of the time, and p50 falls to 187 µs.
3. About 16,000 requests per second in both cases. The helpers have nearly nothing to take over.
:::

## application: Should you turn them on?

They probably help if all of these are true:

- The main thread of Redis uses one processor core at 100%. On Linux, `top -H` shows each thread.
- The computer has at least four cores, and some of them have nothing to do.
- Many clients send many small commands, or the values are big, or the connections use [[TLS]]. With TLS every message is encrypted, and that is extra work that the helpers can do.

They don't help if a few heavy commands take most of the time. Then look at [the lesson about slow commands](/learn/loop-head-of-line) first. They don't help on a computer with two cores either, because there is no free core for them.

**How do you find out?** Ask your server with `INFO stats` and look at two lines:

```text
eventloop_duration_sum:600000000
eventloop_duration_cmd_sum:90000000
```

The first number is the time in which the main thread worked, in µs. The second is the part in which it ran commands. In this example that is 90 of 600 seconds, so 15%. The other 85% is mostly receiving, sending and small jobs. Here, I/O threads are worth a try. If the second number is nearly as big as the first, they are not.

**How do you turn them on?** Write this into the file `redis.conf` and restart Redis:

```conf
io-threads 4
```

The number includes the main thread:

| Setting | Main thread | Helpers |
|---|---|---|
| `io-threads 1` (the normal value) | 1 | none |
| `io-threads 4` | 1 | 3 |
| `io-threads 7` | 1 | 6 |

The comments in `redis.conf` advise you to leave at least one core free: 3 threads on a computer with 4 cores, and 7 on one with 8. So the `io-threads 4` above needs at least 5 cores. This setting can't be changed while Redis runs. Measure before and after with your own requests, because results of other people don't tell you much about your server.

## performance: And if that is not enough?

If the commands themselves need the whole main thread, the way forward is more Redis servers. Each server gets a part of the keys and has its own main thread. This is called a [[cluster]], and [a later lesson](/learn/cluster-slots) shows how it works.

**Why don't the commands run on several threads?** Then two commands could change the same value at the same time. To prevent that, a thread must put a [[lock]] on the data before it touches it, and the others must wait. Locks take time even if nobody else is there. Some commands also need several keys at once, for example the one that compares two sets. Two threads could then wait for each other forever. Redis keeps the simple way, with one thread for the data.

## internals: How the helpers work in Redis 8

- Every new connection goes to the helper that has the fewest, in `assignClientToIOThread()`. Each helper has its own event loop, in `IOThreadMain()`.
- The helper reads the request and takes it apart. Then it hands the client over to the main thread, which runs the command. After that the client goes back to the helper, which sends the answer.
- Helpers and main thread hand over several clients at a time, usually up to 16. So they don't have to talk to each other for every single request.
- Some clients always stay with the main thread. `isClientMustHandledByMainThread()` decides that. Examples are clients that wait in a command such as `BLPOP`, and clients that listen to messages (Pub/Sub).
- The setting `io-threads-client-types` limits the helpers to some kinds of connections. With the value `normal`, they serve only ordinary clients and no replicas.
- The old setting `io-threads-do-reads` has no effect any more.

## check: Check yourself

:::quiz
? The setting is io-threads 8. Can two INCR commands for different keys run at the same time?
- [ ] Yes, because there are eight threads
- [x] No, the main thread still runs all commands, one after another
- [ ] Only if the keys are in different databases
> The other threads read requests and send answers. They never change the data.
? Which server gains most from I/O threads?
- [ ] One with a few clients that run long scripts
- [x] One with thousands of clients that send small commands over TLS
- [ ] One that combines two very big sets every night
> There the time goes into receiving, sending and encrypting. That is work the helpers can take over.
? A request needs 5 µs to read, 90 µs to run and 5 µs to send. How much can I/O threads help at best?
- [ ] They make the server about four times as fast
- [x] They help only a little, because the main thread still needs 90 of the 100 µs
- [ ] They halve the time, because reading and sending disappear
> The most you can gain is the 10 µs for reading and sending.
:::

## challenge: Do more threads help?

:::challenge io-threads-help

## next: How fast is fast?

You know what the main thread does and who helps it. The next module shows how to measure all this: how long requests take, and how many Redis can answer.

## refs
- src: iothread.c IOThreadMain | The loop of a helper
- src: iothread.c assignClientToIOThread | A new connection goes to the helper with the fewest
- src: iothread.c isClientMustHandledByMainThread | Which clients stay with the main thread
- src: server.h IO_THREAD_MAX_PENDING_CLIENTS | How many clients are handed over together
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/ | Why Redis uses one thread for commands
- doc: https://redis.io/docs/latest/commands/info/ | INFO and the times of the event loop
