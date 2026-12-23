---
title: When a script never ends
minutes: 10
summary: While a script runs, no other command runs. After 5 seconds, other clients get the answer BUSY. A script that has only read can be stopped with SCRIPT KILL. One that has already written can't be stopped without losing data. So give every loop a limit before you use it.
versions: The setting busy-reply-threshold was called lua-time-limit before Redis 7. The old name still works.
objectives:
- Say what other clients notice while a script runs
- Stop a script, and know when that isn't possible
- Cut a long job into small parts
concepts:
- Script
- Main thread
- Snapshot
- Slow log
---
## problem: Everything stands still

Somebody has written a script that cleans up. It goes through all old carts and deletes them. In the test there were 50 carts. In the real shop there are two million.

At 14:03 it starts. From 14:03 on, no page of the shop opens any more.

## concept: One counter, one customer

You know it from [the event loop](/learn/loop-head-of-line): Redis has one counter, and one customer after another. A script is one customer. If they need ten seconds, all others wait ten seconds.

What do the others notice?

- **At first nothing.** Their commands simply get no answer.
- **After 5 seconds** they get an error:

```text
BUSY Redis is busy running a script. You can only call SCRIPT KILL or SHUTDOWN NOSAVE.
```

The time is set with `busy-reply-threshold`. **It doesn't stop the script.** It only tells the others why they are waiting.

## example: How long is a script?

We measured one script with a loop on a real server (Redis 7.0.15, everything on one computer). It runs `INCR` 1,000 times:

```text
2,900 of these scripts in a second, so about 0.35 ms for one
```

So one step costs roughly 0.35 microseconds. From this you can calculate:

| Steps in the loop | How long everybody waits, roughly |
|---|---|
| 1,000 | 0.35 ms |
| 100,000 | 35 ms |
| 2 million | 0.7 s |

And `INCR` is one of the quickest commands. If each step deletes a big key, it takes much longer.

## visual: Get stuck, and get out

:::lab script slow

1. Press "EVAL". Then press "PING" as another client. What is the answer?
2. Press "SCRIPT KILL", and then "PING" again.
3. Choose "Writes, and then never ends". Press "EVAL", and then "SCRIPT KILL". Why doesn't it work now?
4. Press "SHUTDOWN NOSAVE". What does it cost?

:::reveal What you should see
1. `BUSY`. The main thread has no time for it.
2. The script has stopped, and `PING` gets `PONG`.
3. `UNKILLABLE`. The script has already written something. If Redis stopped it now, its work would be half done, and others would see that.
4. The server stops without saving. Everything since the last save is gone.
:::

We tried all of this on a real server, with the same answers.

## application: Cut the job into parts

A script should have a limit that you know before it starts. So don't delete all old carts. Delete a hundred of them, and call it again:

```lua
local old = redis.call('ZRANGE', KEYS[1], '-inf', ARGV[1], 'BYSCORE', 'LIMIT', 0, 100)
for _, cart in ipairs(old) do
  redis.call('ZREM', KEYS[1], cart)
end
return #old          -- 0 means: finished
```

Your program calls it until the answer is 0. Between two calls, all others get their turn. This is the same idea as in [cutting long jobs into steps](/learn/loop-long-jobs).

**Before you put a script on the real server, ask:**

1. How often does the loop run at most? If you can't say it, add a limit.
2. How big are the values that it touches?
3. Can the same thing be done with one command, or in the program?

**If you find a slow script:** [SLOWLOG](/learn/perf-slowlog) shows it, with the time that it took.

:::note trap
Many programs send a command again when no answer comes. While a script runs, these commands pile up. When it ends at last, Redis has to work through all of them. So the trouble lasts longer than the script.
:::

## concept: In a cluster it can get worse

A server that runs a script doesn't answer the other servers of the cluster either, until these 5 seconds have passed. If `cluster-node-timeout` is shorter than that, the others think that [the server is down](/learn/cluster-failure-detection), and a replica takes over. The slow script has caused a failover.

## internals: A look at the clock

This part is for people who like to read code. You don't need it for the questions.

Lua calls a small function of Redis after every 100,000 steps: `luaMaskCountHook()`, which asks `scriptInterrupt()`. It looks at the clock. When the time is over, it begins to answer other clients in between, but only with `BUSY`.

`scriptKill()` sets a mark, and the script stops at the next look at the clock. If the script has already written, it answers `UNKILLABLE`.

## check: Check yourself

:::quiz
? What does busy-reply-threshold do when the time is over?
- [ ] It stops the script
- [x] Other clients get the error BUSY and no longer wait without an answer
- [ ] It moves the script to another thread
> The script goes on. Somebody has to stop it.
? A script has been running for 20 seconds. It has already written one key. SCRIPT KILL answers UNKILLABLE. What can you do?
- [ ] Close the connection of the client that sent it
- [ ] Send SCRIPT KILL again
- [x] Wait, or use SHUTDOWN NOSAVE and lose the changes since the last save
> Redis doesn't stop a script that has already written something.
? A script should delete a million old entries. What is a good way?
- [ ] Set busy-reply-threshold to 10 minutes
- [x] Delete 100 in each call, and call it again and again
- [ ] Run it at night
> Between the calls, all other clients get their turn. Nobody notices it.
:::

## challenge: Can you still stop it?

:::challenge stop-the-script

## next: Three servers

On one server, a script can reach every key. In a cluster, it can't.

## refs
- src: script.c scriptInterrupt | Looks at the clock, and answers others
- src: script.c scriptKill | Stops it, or answers UNKILLABLE
- src: redis.conf busy-reply-threshold | 5,000 milliseconds
- doc: https://redis.io/docs/latest/commands/script-kill/ | SCRIPT KILL
- doc: https://redis.io/docs/latest/develop/programmability/ | Scripts that run for a long time
