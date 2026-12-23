---
title: One slow command makes everyone wait
minutes: 11
summary: Redis runs one command at a time. So while a slow command runs, all other clients wait, even for something very quick. An average hides this problem, but p99 shows it. The slow log shows you which command it was.
versions: The same in every version.
objectives:
- Calculate how long a quick command waits behind a slow one
- Explain why the average hides slow requests
- Say which clients wait, and which don't
concepts:
- Event loop
- Main thread
- Latency
- Head-of-line blocking
- Median
- Percentile
- Slow log
---
## problem: A GET that took half a second

Your shop is slow for a moment. In your measurements you find a `GET` that took 480 ms. The value is only 12 bytes long, the network is fine, and the computer has little to do.

What happened? In the same second, a colleague typed `KEYS invoice:*` on the same Redis server.

## concept: The line at the cash desk

Think of a supermarket with a single cash desk. You only want to buy a bottle of water. But the person in front of you has a full cart. You wait as long as that person needs, although your own purchase takes a few seconds.

Redis is this cash desk. The [[main thread]] runs one command after another. While one command runs, Redis doesn't read what other clients send. Their commands wait. This is called [[head-of-line blocking]].

How long does a command wait? Until the slow command is finished, and then until everybody in front of it is served:

```text
waiting time = rest of the slow command + all commands in front
finished     = waiting time + the time of your own command
```

## example: Calculate the waiting time

A command starts that runs for 80 ms. After 20 ms, ten clients send a `GET` at the same moment. Each `GET` needs 0.1 ms to run. How long does the last of them take?

1. The slow command has already run for 20 ms, so it still needs 80 - 20 = 60 ms.
2. Then the ten `GET` commands run one after another: 10 × 0.1 ms = 1 ms. The last one is finished at the end of that.
3. Together that is 61 ms.

Without the slow command, it would have been 1 ms.

## example: Why the average hides the problem

Say you measure 1,000 requests. 950 of them took 0.2 ms. The other 50 had to wait behind a slow command and took 100 ms.

| Number | Value | What it tells you |
|---|---|---|
| **p50**, also called the [[median]]: half of the requests were quicker | 0.2 ms | Looks perfect |
| Average | 5.2 ms | Looks a little slow, but no request really took 5 ms |
| **p99**: 99 of 100 requests were at most this slow | 100 ms | Shows the problem |

So always look at p99 too. One visitor's page often needs many requests. If only 1 of 100 is slow, a large part of your visitors still notices it.

## experiment: Add one slow command

:::lab event-loop slow

1. There is no slow command yet. Look at p50 and p99, and press "Keep these numbers to compare".
2. Set "One slow command" to 5 ms. Which of the two numbers changes? How many requests are slow?
3. Set "Clients" to 20. The slow command is still the same. How many requests are slow now?

:::reveal What you should see
1. p50 is 211 µs and p99 is 248 µs. Both are good. Most of that time is the network.
2. p50 stays the same, but p99 jumps to about 5.2 ms. That is more than 20 times as long. 10 requests are slow, one for each client.
3. 20 requests are slow. The same command now hurts twice as many clients. p99 still shows about 5.2 ms, because each client waits for the same slow command.
:::

## application: Find out who was in front

If quick commands are sometimes slow, look for a slow one in front of them.

- **`SLOWLOG GET 10`** shows the last ten commands that needed 10 ms or more. In our story, `KEYS invoice:*` stands there with 480 ms.
- **`INFO commandstats`** shows for each kind of command how often it ran and how long it took on average.
- **`redis-cli --bigkeys`** looks for the biggest keys, in small steps.

[Module 18](/learn/perf-slowlog) shows how to read these numbers. The next lesson shows what to send instead of a slow command.

## internals: Why Redis doesn't interrupt a command

The function `call()` runs a command until it is finished. Redis can't pause it to serve somebody else. That keeps Redis simple, and it is the reason why a command is [[atomic]].

There is one exception. If a Lua script runs for more than 5 seconds (`busy-reply-threshold`), Redis starts to answer other clients again. But it answers with the error `BUSY`. This lets you stop the script with `SCRIPT KILL`, if the script hasn't changed any data yet.

**A waiting client is not a waiting server.** `BLPOP jobs 30` means: "Give me the first value of the list `jobs`. If it is empty, wait up to 30 seconds." Then Redis writes down that this client is waiting, and goes on with the others. When somebody adds a value to the list, Redis answers the waiting client.

## check: Check yourself

:::quiz
? A command starts that needs 100 ms. 30 ms later, a client sends a quick GET. About how long does this GET take?
- [ ] Less than 1 ms
- [x] About 70 ms
- [ ] 100 ms
> The slow command still needs 100 - 30 = 70 ms. After that the GET runs quickly.
? p50 is 0.3 ms and p99 is 200 ms. What does that tell you?
- [ ] Everything is fine, because most requests are quick
- [x] Some requests wait very long, probably behind a slow command
- [ ] The network is too slow
> A slow network would make all requests slower, so p50 would be high too.
? A client sends BLPOP jobs 30, and the list is empty. Who waits?
- [ ] All clients, for up to 30 seconds
- [x] Only this client
- [ ] Nobody, because Redis answers with an error
> Redis remembers the client and goes on serving the others.
:::

## challenge: Calculate the wait

:::challenge hol-wait

## next: What to send instead

You can't pause a command. But you can send many short ones instead of a long one. The next lesson measures how much that helps.

## refs
- src: server.c call | Runs a command until it is finished
- src: blocked.c blockClient | Lets one client wait, and not the server
- src: slowlog.c slowlogPushEntryIfNeeded | Writes a slow command into the list
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/ | How to find out why Redis is slow
- doc: https://redis.io/docs/latest/commands/slowlog-get/ | The slow log
- doc: https://redis.io/docs/latest/commands/blpop/ | BLPOP
