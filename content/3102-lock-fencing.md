---
title: Leases, pauses and fencing tokens
minutes: 10
summary: A program can stand still for some seconds without noticing it. Then its lock is over, but it goes on writing. The lock can't prevent this. A number that grows with each lock can, if the storage refuses everything with an older number.
objectives:
- Say why a lock can't stop a worker that was asleep
- Give each lock a number, and check it where the data is written
- Know when a simple lock is enough
concepts:
- Lock
- Lease
- Fencing token
---
## problem: Back from a long sleep

Worker A takes the lock for a report, for 10 seconds, and begins. Then its program stands still for 15 seconds. The lock ends. Worker B takes it, writes a newer report, and is done.

Now A wakes up. For A, no time has passed. It's in the middle of its work, so it writes its old report over the new one.

Both have used the lock correctly. And the storage has the wrong report.

## concept: A hotel room until 11 o'clock

A lock with an end is called a [[lease]]. It's like a hotel room: it's yours until 11 o'clock. If you oversleep, the hotel gives the room to somebody else. But you are still in it, and you don't know that anything has changed.

How can a program oversleep?

- It cleans up its memory, and everything else stands still. Java and Go programs do this, for example.
- The whole virtual machine is moved to another computer.
- The computer has too little memory, and it waits for the disk.
- A message is on the way for a long time, and arrives late.

**"Then I'll look at the lock right before I write."** This doesn't help. A program can also stand still *between* looking and writing.

So the worker can't protect the data. The storage must do it.

## concept: A number that only goes up

Each time somebody gets the lock, they also get a number: 34, 35, 36. The worker sends it with everything it writes. The storage remembers the highest number that it has seen, and refuses everything below it. This number is called a [[fencing token]].

```text
A gets the lock and number 34, and falls asleep
B gets the lock and number 35, and writes      -> stored, highest number: 35
A wakes up and writes with number 34           -> refused, 34 is below 35
```

## visual: The storage says no

:::lab lock fencing

1. Press "A: take the lock". Which number does it get? Then press "A: stand still", and "Wait 5 seconds" twice.
2. Press "B: take the lock" and "B: write". Then press "A: go on" and "A: write". What does the storage do?
3. Press "Reset", choose "It takes everything", and do the same again. Whose report is in the storage at the end?
4. Would "With DELEX and IFEQ" have helped in step 3?

:::reveal What you should see
1. A gets 34.
2. It refuses. B had 35, and A comes with 34.
3. The old report of A.
4. No. This is only about giving the lock back. The wrong write came before that.
:::

## example: Get the lock and the number together

Redis has no ready command for this. A small script does both in one step:

```lua
if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then
  return redis.call('INCR', KEYS[2])
end
return false
```

```text
> EVAL "..." 2 lock:{report} number:{report} a81f 10000
(integer) 34
```

The storage has to check the number. In a database, that's one more condition:

```text
UPDATE reports SET text = '...', number = 34
WHERE id = 7 AND number <= 34
```

The sign `<=` also lets the worker write a second time with the same number. If the answer is "0 rows changed", somebody newer was there.

In a cluster, [both keys must have the same slot](/learn/lua-cluster). That's why `{report}` is in both names.

## application: What does a mistake cost?

Before you build this, ask what happens if two work at the same time:

| It costs | Example | What you need |
|---|---|---|
| A bit of time | A page is calculated twice | A simple lock |
| Trust | A mail goes out twice | A simple lock, and a note that it was sent |
| Data or money | A payment is made twice | Numbers that the storage checks, or a rule in the database |

In the first case, the lock is only there to save work. In the last case, **the lock alone is never enough**.

And often, a rule in the database makes the lock unnecessary: "change this only if it still has version 12".

## performance: What does it cost?

One `INCR` for each lock, and one comparison for each write. That's nothing. The real price is another one: everything that writes must send the number, and the storage must check it. If you can't change the storage, you can't use this.

And think about the counter. If Redis loses its data, it begins at 1 again. Then the storage refuses everybody, because it has seen 35 already. That's safe, but nothing works any more. So save the counter [with the append-only file](/learn/aof-fsync), or set it again from the storage.

## internals: Nobody rings the bell

This part is for people who like to read code. You don't need it for the questions.

When a key ends, `keyIsExpired()` simply finds that the time is over. Redis doesn't tell the worker. There are [messages about expired keys](/learn/expiration-messages), but a program that stands still doesn't read messages.

The script runs in one piece (`evalGenericCommand()`). So two workers never get the same number.

## check: Check yourself

:::quiz
? A looks at the lock right before it writes. Why isn't that safe?
- [ ] Looking takes too long
- [x] A can stand still between looking and writing
- [ ] Redis doesn't show locks to other clients
> Each gap can become long, however short it looks.
? Who has to check the number?
- [ ] Redis
- [ ] The worker, before it writes
- [x] The storage that gets the data
> Only the storage sees in which order the writes really arrive.
? A lock is there so that two servers don't calculate the same page at once. Do you need numbers for it?
- [x] No, the worst case is a bit of work done twice
- [ ] Yes, always
- [ ] Yes, but only in a cluster
> Numbers are for data that can be damaged.
:::

## challenge: Which writes get through?

:::challenge fence-order

## next: Five servers in place of one

With these numbers, a sleeping worker does no harm any more. But everything still depends on one Redis server. Next you'll see an idea with five servers, and why people argue about it.

## refs
- src: db.c keyIsExpired | Is the time of a key over?
- src: eval.c evalGenericCommand | A script runs in one piece
- doc: https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/ | Locks with Redis, with a note about these numbers
- doc: https://redis.io/docs/latest/commands/incr/ | INCR
