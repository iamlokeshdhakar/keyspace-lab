---
title: SET NX and safe release
minutes: 11
summary: A lock makes sure that only one program does a job at a time. In Redis, one command takes it. The lock needs an end, in case its owner crashes. And it needs a secret name of the owner, so that nobody gives back the lock of somebody else.
versions: DELEX and the word IFEQ came with Redis 8.4. Before that, you need a small script for giving a lock back.
objectives:
- Take a lock with one command
- Give it back without taking it from somebody else
- Choose how long a lock should last
concepts:
- Lock
- TTL
- Atomic
- Race condition
- Asynchronous
---
## problem: Two invoices

Two servers find the same job: "Send invoice 7." Both send it. Now the customer has two invoices, and calls you.

You want only one server to do the job. The servers don't know each other. But both know Redis.

## concept: The key to the only bathroom

A small café has one bathroom, and its key hangs at the counter. If the key is gone, you wait. If you have it, nobody else gets in. Afterwards you bring it back.

A [[lock]] in Redis is a key, too. Whoever can create it has the lock:

```text
SET lock:invoice:7 a81f NX PX 30000
```

1. `NX` means: only if this key doesn't exist yet. If two servers try at the same moment, exactly one gets `OK`. The other gets `(nil)`.
2. `PX 30000` means: the key ends after 30 seconds. If the server crashes, the lock is free again by itself. Without this, nobody could ever send invoice 7.
3. `a81f` is a random text. It says **who** has the lock. Make a new one each time.

All three belong in one command. If you write `SET ... NX` first and `EXPIRE` later, a crash in between leaves a lock without an end.

## concept: Give back only your own lock

Why the random text? Look at this:

1. A takes the lock for 10 seconds. The job takes longer than usual.
2. After 10 seconds, the lock ends. B takes it.
3. A is finished and sends `DEL lock:invoice:7`.
4. Now A has deleted the lock **of B**. A third server can take it, although B is still working.

So delete the key only if your own text is in it:

```text
DELEX lock:invoice:7 IFEQ a81f
```

The answer is 1 if it was your lock, and 0 if not. For Redis before 8.4, a script does the same:

```lua
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
```

It must be [[one step|Atomic]]. If your program asks with `GET` first and deletes afterwards, the lock can change its owner in between.

## example: In a program

```python
def send_invoice(id):
    token = secrets.token_hex(16)                    # who am I?
    if not r.set(f"lock:invoice:{id}", token, nx=True, px=30_000):
        return                                       # somebody else does it
    try:
        if not already_sent(id):                     # look again
            send_mail(id)
            mark_as_sent(id)
    finally:
        r.execute_command("DELEX", f"lock:invoice:{id}", "IFEQ", token)
```

Look at `already_sent()`. Perhaps another server finished this job a second ago and gave the lock back. So after you get a lock, always look first whether there is still something to do.

## visual: Two workers, one lock

:::lab lock basic

1. Press "A: take the lock", and then "B: take the lock". What does B get?
2. Press "A: give it back". Can B take the lock now?
3. Press "Reset". Press "A: take the lock", "A: stand still", and "Wait 5 seconds" twice. Then press "B: take the lock", "A: go on", "A: write" and "A: give it back". Read the log.
4. Press "Reset", choose "With DELEX and IFEQ", and do step 3 again. Does B keep its lock? Is everything good now?

:::reveal What you should see
1. `(nil)`, because A has the lock.
2. Yes.
3. The lock of A was over, and B had it. A has written although it had no lock. And then A has deleted the lock of B.
4. B keeps its lock. But A has still written without one. Giving back carefully doesn't help against this. The next lesson does.
:::

## application: How long should a lock last?

- **Too short:** a healthy worker loses its lock in the middle of the job.
- **Too long:** if a worker crashes, everybody waits for nothing.

A good beginning: a few times as long as the job normally takes. If the job sometimes takes much longer, let the worker ask for more time while it works:

```text
SET lock:invoice:7 a81f IFEQ a81f PX 30000
```

This gives the lock 30 new seconds, but only if it's still yours.

And whoever doesn't get the lock shouldn't ask again a thousand times. Wait for a short random time, try a few times, and then give up.

## performance: What if Redis itself fails?

With one Redis server, the lock works as long as this server lives. If you have [a replica](/learn/replication-basics), it's tempting to think that you are safe. You aren't:

1. A takes the lock on the primary.
2. The primary crashes before it has sent the lock to the replica. [It doesn't wait for the replica](/learn/replication-lag).
3. The replica becomes the new primary. It has never heard of this lock.
4. B takes the lock, too.

That's rare. So ask yourself: **what does it cost if two work at the same time, once in a year?** If one mail goes out twice, a simple lock is enough. If money is moved twice, read the next lesson first.

:::note trap
Sometimes you don't need a lock at all. If your database can say "there is only one invoice for each order", let the database do it. It's safer than every lock.
:::

## internals: Look and delete in one step

This part is for people who like to read code. You don't need it for the questions.

`delexCommand()` in `db.c` finds the key, compares and deletes:

```c
if (!strcasecmp("ifeq", condition)) {
    robj *valueobj = getDecodedObject(o);
    sds match_value = c->argv[3]->ptr;
    if (sdscmp(valueobj->ptr, match_value) == 0)
        should_delete = 1;
```

All of this is one command, so nobody comes in between. `keyIsExpired()` decides whether a lock is over. It uses the normal clock of the server. So if somebody changes this clock, the locks end too early or too late.

## check: Check yourself

:::quiz
? What is the random text in the lock good for?
- [ ] It makes the lock faster
- [x] A worker can see whether the lock is still its own
- [ ] Redis needs it for NX
> When the time of the lock is over, somebody else may have it. Then you must not delete it.
? A worker crashes while it has the lock. What happens?
- [x] The lock ends when its time is over
- [ ] The lock stays until somebody restarts Redis
- [ ] Redis notices the crash and deletes the lock at once
> Redis doesn't know what a worker does. Only PX helps here.
? You have a primary and a replica. Why can two workers still get the same lock?
- [ ] The replica doesn't know NX
- [x] The primary can crash before the replica has got the lock
- [ ] Keys with PX aren't copied
> The primary says OK first and copies later. After a crash, the new primary doesn't know the lock.
:::

## challenge: Take it only once

:::challenge lock-acquire

## next: The worker that doesn't know

In step 4 of the lab, a worker wrote although its time was over. It simply didn't know. Next you'll see how the storage can refuse such a write.

## refs
- src: db.c delexCommand | Compares and deletes in one step
- src: t_string.c setGenericCommand | NX, PX and IFEQ
- src: db.c keyIsExpired | Is the time of a key over?
- doc: https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/ | Locks with Redis
- doc: https://redis.io/docs/latest/commands/delex/ | DELEX
- doc: https://redis.io/docs/latest/commands/set/ | SET with NX, PX and IFEQ
