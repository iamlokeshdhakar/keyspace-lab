---
title: Count with a time limit
minutes: 13
summary: Many counters should start again after some time, for example every minute. INCR counts and EXPIRE sets the end. These are two commands, and if your program stops between them, the counter stays forever. This lesson shows how to do both in one step, and what to do when one counter gets too many requests.
objectives:
- Find the gap between two commands that belong together
- Give a counter a TTL without such a gap
- Share one busy counter between several keys
concepts:
- Command
- Atomic
- TTL
- Rate limiter
- MULTI
---
## problem: The user who was blocked forever

A website allows each user 100 requests per minute. It counts them in Redis. For every request, the program sends this command:

```redis
INCR hits:user7
```

`INCR` adds 1 to the counter and answers with the new value. If the answer is 1, this was the first request of a new minute. Then the program sends a second command:

```redis
EXPIRE hits:user7 60
```

`EXPIRE` says that Redis deletes the counter after 60 seconds. This time is called the [[TTL]]. After that, a new minute starts at 0. A rule like this is called a [[rate limiter]].

One day the program crashes after the first `INCR` and before `EXPIRE`. Now the counter has no TTL. For the next request, `INCR` answers 2, so the program doesn't send `EXPIRE`. Redis never deletes the counter. It grows past 100 and stays there, and user 7 is blocked forever.

Each command did its work correctly. The mistake is the gap between them.

## concept: One command is safe, two commands are not

Redis runs one command at a time. `INCR` reads the number, adds 1 and saves it, and no other command can run in the middle. This is called [[atomic]].

But this promise is for **one** command. Between two commands, a lot can happen: another client can send something, or your program can crash. For the two commands above you have three ways to close the gap.

**Way 1: MULTI and EXEC.**

`MULTI` starts a group of commands. Redis doesn't run them yet. It only collects them and answers `QUEUED`. `EXEC` runs the whole group at once, and nothing from other clients can come in between.

```redis
MULTI
INCR visits:ana
EXPIRE visits:ana 300 NX
EXEC
```

The answer to `EXEC` holds the answers of both commands:

```text
1) (integer) 1
2) (integer) 1
```

- The first line is the new value of the counter.
- The second line means that `EXPIRE` has set the TTL.

If your program crashes before `EXEC`, Redis runs none of the commands. So the counter never exists without a TTL.

**What does `NX` mean?** `NX` is an option of `EXPIRE`: set the TTL only if the key has none yet. With the second visit, the same group answers `2` and `0`. The `0` means that the TTL was not changed. Without `NX`, every visit would start the 300 seconds again, and a busy counter would never end.

**Way 2: a script.**

You can send Redis a small [[script]] with both commands. Redis runs the script as if it were one command. Scripts come later in this course.

**Way 3: INCREX.**

Redis 8.8 added a command that does both:

```redis
INCREX visits:ana EX 300 ENX
```

`EX 300` is the TTL in seconds. `ENX` is the same idea as `NX` above: set the TTL only if the key has none yet. The answer has two numbers: the new value, and how much was added. The simulated server on this site doesn't know `INCREX` yet.

## example: A repair that still has a gap

Some programs create the counter first, together with its TTL, and then count:

```redis
SET visits:ana 0 EX 60 NX
INCR visits:ana
```

`EX 60` sets the TTL. Here `NX` belongs to `SET`, and it means: save the value only if the key doesn't exist. This looks safe, but it isn't. Look at what can happen when the old counter is almost at its end:

| Time | Command | What happens |
|---|---|---|
| 59.999 s | `SET visits:ana 0 EX 60 NX` | The old counter still exists, so Redis does nothing |
| 60.000 s | | The time of the old counter is over |
| 60.001 s | `INCR visits:ana` | Redis finds no counter and creates a new one. It has no TTL |

This happens rarely. But if you get millions of requests, even a rare mistake happens again and again.

## experiment: Build a counter that ends

The two Skip buttons move the clock of this small server forward, so you don't have to wait.

:::lab terminal limit

1. Type `INCR visits:ana` and then `TTL visits:ana`. Now press "Skip an hour" and type `GET visits:ana`. Is the counter gone?
2. Type `MULTI`, then `INCR visits:ben`, then `EXPIRE visits:ben 60 NX`, then `EXEC`. Look at the answers after each line.
3. Press "Skip 10 seconds" and send the same four lines again. Then type `TTL visits:ben`. Did the 60 seconds start again?
4. Press "Skip an hour" and type `GET visits:ben`.

:::reveal What you should see
1. No. `TTL` answers -1, because the counter has no end. After an hour it is still 1. This is the user who is blocked forever.
2. `MULTI` answers `OK`. The next two lines answer `QUEUED`: Redis only collects them. `EXEC` answers with 1 and 1: the counter is 1, and the end time was set.
3. No. `EXEC` answers with 2 and 0, and `TTL` answers about 50. Because of `NX`, only the first visit decides when the counter ends.
4. `(nil)`. The counter is gone, and the next visit starts a new one.
:::

## application: When one counter gets too many requests

A counter is one key, and one Redis server runs all commands for that key. For most websites that is more than enough. If it isn't, share the counts between several keys.

**An example.** You count the views of video 42. Instead of one key you use 16 keys, from `views:42:0` to `views:42:15`. For each view, your program chooses one of them at random:

```redis
INCR views:42:7
```

To get the total, your program reads all 16 keys with one `MGET` and adds the numbers. Counting is then shared, and in a [[cluster]] the keys can be on different servers. The price: reading the total is more work.

Do you want to know how many **different** people watched the video? Then a counter is the wrong tool, because the same person can come twice. A [[HyperLogLog]] can estimate that number, and it needs only about 12 KB, however many people come.

## performance: What the safe ways cost

Four commands instead of two sounds like twice the time. It isn't, if your program sends all four lines together and then reads all answers. Then they need only one trip through the network. Most client libraries do that by themselves for `MULTI` and `EXEC`. This is called [[pipelining]].

The work inside Redis is tiny. Each of these commands is [[O(1)]]: it doesn't matter how high the counter is or how many keys there are.

Think of the memory too. Every user who comes gets a key. With a TTL, the keys disappear by themselves. Without one, a website with a million users keeps a million old counters.

## check: Check yourself

:::quiz
? Your program may crash at any moment. Which way makes sure that the counter always has a TTL?
- [ ] Send INCR. If the answer is 1, send EXPIRE
- [x] Send INCR and EXPIRE with NX between MULTI and EXEC
- [ ] Send EXPIRE first, then INCR
> With MULTI, Redis runs both commands or neither. If you send INCR first and EXPIRE later, a crash between them leaves a counter without a TTL. If you send EXPIRE first, it does nothing, because the key doesn't exist yet.
? Why do we write NX at the end of EXPIRE visits:ana 300 NX?
- [ ] So that Redis creates the key if it doesn't exist
- [x] So that later visits don't start the 300 seconds again
- [ ] So that the counter ends at 300
> NX sets the TTL only if the key has none. The first visit decides when the counter ends.
? The views of one video are counted in 16 keys. How do you get the total?
- [ ] Read any one of them and multiply by 16
- [x] Read all 16 with MGET and add the numbers
- [ ] Send INCR to all 16 keys
> Each key has only a part of the counts. The parts are not exactly equal, so you have to add them.
:::

## challenge: Count with a time limit

:::challenge safe-counter

## next: Many values under one key

You know strings from the outside and the inside, and you can count without gaps. So far, each key had one value. The next lesson is about lists, which hold many values under one key. You add them at both ends and read them in order.

## refs
- src: t_string.c incrDecrCommand | INCR
- src: expire.c expireGenericCommand | EXPIRE and its options
- src: multi.c execCommand | EXEC runs the whole group
- doc: https://redis.io/docs/latest/commands/incr/ | INCR, with the rate limiter and its gap
- doc: https://redis.io/docs/latest/commands/expire/ | EXPIRE and its options NX, XX, GT and LT
- doc: https://redis.io/docs/latest/commands/increx/ | INCREX, new in Redis 8.8
- doc: https://redis.io/docs/latest/develop/using-commands/transactions/ | MULTI and EXEC
