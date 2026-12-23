---
title: Cut a long job into steps
minutes: 11
summary: Redis can't pause a command, so you cut the job yourself. We measured it. KEYS over a million keys stopped everybody for 73 ms. SCAN in 1,000 steps needed ten times as long in total, but no other client waited longer than about 2 ms.
versions: SCAN works in every version. UNLINK came with Redis 4.0.
objectives:
- Replace a long command by many short ones
- Explain why the steps take longer in total, and why that's fine
- Choose a good size for one step
concepts:
- Head-of-line blocking
- Cursor
- O(n)
- Lua script
- Main thread
---
## problem: You really need all the keys

`KEYS invoice:*` makes everybody wait. You know that now. But tonight you have to find all invoices, among a million keys. The work has to be done. How do you do it without stopping the shop?

## concept: Let others go first

Think of the supermarket again. You have to buy 500 things. If you put all of them on the belt, the line behind you waits for half an hour.

So you take ten things, pay, and go to the end of the line. Then you take the next ten. You need longer in total. But nobody behind you waits for more than ten things.

`SCAN` works this way. It looks at some keys, gives you what it has found, and a number, the [[cursor]]. With this number you ask for the next part:

```redis
SCAN 0 MATCH invoice:* COUNT 1000        # answer: cursor 655360 and some keys
SCAN 655360 MATCH invoice:* COUNT 1000   # go on until the cursor is 0
```

Between two steps, Redis serves everybody else.

## example: What we measured

We put a million keys into Redis 7.0.15, on a computer with 4 cores. While each job ran, another client sent one `GET` after another. We wrote down how long its slowest `GET` took.

| Job | Time in total | The slowest `GET` of the other client |
|---|---|---|
| `KEYS invoice:*` | 74 ms | 73 ms |
| `SCAN` with `COUNT 1000`, 1,000 steps | 688 ms | 2.3 ms |
| `SCAN` with `COUNT 100`, 10,000 steps | 1,725 ms | 8.5 ms |
| One script over a million keys | 1,959 ms | 1,959 ms |
| 1,000 scripts over 1,000 keys each | 1,595 ms | 8.5 ms |

The steps cost more in total, because each one has to travel to Redis and back. But the others hardly notice them. For a shop with many clients, that is the better deal.

:::note version
Measured, not simulated. Both clients ran in one Python program on the same computer, so a part of the 8.5 ms comes from Python and not from Redis. Your numbers will differ.
:::

## visual: Send a long job

Every 2 ms, another client sends a `GET`. You add the long job.

:::lab event-loop line

1. Press "Send the long job" and then "10 ms later" twice. How many `GET` commands are waiting?
2. Press "100 ms later". How long did the longest `GET` take?
3. Choose `SCAN in 1,000 steps`, send it, and press "100 ms later" several times.
4. Compare "One script for a million keys" with "1,000 scripts for 1,000 keys each".

:::reveal What you should see
1. Ten are waiting. The main thread is busy with `KEYS`, and nobody can overtake it.
2. 72 ms. All `GET` commands that came during `KEYS` were slow, except the last few.
3. The long job runs for about 700 ms. In that time, no `GET` takes longer than 0.5 ms.
4. With one script, everybody waits for almost 2 seconds. With many scripts, a `GET` waits at most 1.3 ms.
:::

## application: What to use instead

A command is slow when it has to touch many things at once. These are the usual ones:

| Slow with a lot of data | Better |
|---|---|
| `KEYS user:*` | `SCAN` with `MATCH user:*` |
| `HGETALL` on a very big hash | `HMGET` for the fields you need, or `HSCAN` |
| `SMEMBERS` on a very big set | `SSCAN`, or `SISMEMBER` for one question |
| `LRANGE list 0 -1` | `LRANGE list 0 99`, page by page |
| `DEL` on a very big key | `UNLINK`, which the next lesson explains |
| `SUNION` and `SORT` over big data | Do it on a [[replica]], or keep the result ready |
| One long [[Lua script]] | Several short scripts |

All of these are fine with little data. `HGETALL` on a hash with 20 fields is quick. Ask yourself how big a key can become.

## performance: How big should one step be?

- **Too small:** with `COUNT 10` you need 100,000 trips for a million keys. The job takes very long, and all these trips cost processor time too.
- **Too big:** with `COUNT 1000000` it is `KEYS` again.
- **A good start:** 100 to 1,000 keys. One step should take less than 1 ms.

If the server is very busy, let your program sleep for a few milliseconds between the steps.

:::note trap
Things can change between two steps. `SCAN` may show a key twice, or miss one that was added in the meantime. A long command sees one moment, and many steps don't. If you need one exact moment, you have to use one command.
:::

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `keysCommand()` in `db.c` goes through all keys in one loop. Nothing can interrupt it.
- `scanGenericCommand()` does `SCAN`, `HSCAN`, `SSCAN` and `ZSCAN`. It stops when it has seen about `COUNT` keys. If it finds very few, it stops after 10 × `COUNT` places in the table.
- If a Lua script runs for more than 5 seconds (`busy-reply-threshold`), Redis answers other clients with the error `BUSY`. Then you can stop the script with `SCRIPT KILL`, as long as it hasn't changed any data.

## check: Check yourself

:::quiz
? SCAN needed ten times as long as KEYS in total. Why is it still better on a busy server?
- [x] The other clients get their turn between the steps
- [ ] It uses a second thread
- [ ] It finds more keys
> What counts for the others is the longest single command, not the whole job.
? One step of your job takes 40 ms. What should you do?
- [ ] Nothing, 40 ms are short
- [x] Make the steps smaller
- [ ] Put all steps into one script
> Everybody waits for up to 40 ms in each step. Aim for less than 1 ms.
? What can happen between two steps of SCAN?
- [ ] The cursor becomes invalid
- [x] Other clients add and delete keys
- [ ] Redis blocks all writes until you finish
> That's the price of steps: you don't see one exact moment.
:::

## challenge: Plan the steps

:::challenge scan-steps

## next: Can somebody else do it?

Some jobs don't need the main thread at all. The next lesson shows who works beside it.

## refs
- src: db.c keysCommand | KEYS: one loop over everything
- src: db.c scanGenericCommand | SCAN and its relatives
- src: redis.conf busy-reply-threshold | After 5 seconds, Redis says BUSY
- doc: https://redis.io/docs/latest/commands/scan/ | SCAN, and what it promises
- doc: https://redis.io/docs/latest/commands/keys/ | KEYS, and why to avoid it
- doc: https://redis.io/docs/latest/develop/programmability/eval-intro/ | Lua scripts
