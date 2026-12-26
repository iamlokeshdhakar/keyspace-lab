---
title: Pending entries and recovery
minutes: 12
summary: If a worker crashes, its entries stay pending, and another worker can take them over with XAUTOCLAIM. But nobody knows whether the first one had already finished the work. So every entry can come twice, and your program must make sure that this does no harm.
versions: XAUTOCLAIM came with Redis 6.2, reading with CLAIM with 8.4, IDMP with 8.6, and XNACK with 8.8.
objectives:
- Take over entries from a worker that has crashed
- Put a broken entry aside, so that it doesn't come back forever
- Write a worker that can get the same entry twice
concepts:
- Pending entry
- Acknowledge
- Idempotent
- Stream
---
## problem: Paid twice

Ana reads order 1, takes the money from the customer, and crashes before she can say `XACK`. The entry is still pending.

A minute later, Ben takes it over. He takes the money from the customer, and says `XACK`. Now the customer has paid twice. And neither of them has made a mistake.

## concept: Before or after?

A worker can say "I'm finished" at two moments:

- **Before the work.** If it crashes then, the order is lost. This is called **at most once**.
- **After the work.** If it crashes before saying it, the order comes again. This is called **at least once**.

It's like a letter with a signature. If the postman crosses it off the list before ringing the bell, a letter can get lost. If they cross it off afterwards, somebody may get a second visit.

No setting makes "exactly once" out of this. Redis can't know whether the payment went through. So almost everybody chooses **after the work**, and makes sure that twice does no harm.

## example: Take over an entry

`XPENDING` shows what is open. `XAUTOCLAIM` takes over what has been open for too long:

```text
> XPENDING orders billing
1 entry, from 2-0 to 2-0, ben has 1
> XAUTOCLAIM orders billing ana 60000 0
(nothing, it's pending only since a few seconds)
... a minute later ...
> XAUTOCLAIM orders billing ana 60000 0
2-0  order 2
> XPENDING orders billing - + 10
2-0  ana  4 ms  given out 2 times
```

`60000` means: only what has been pending for 60 seconds or more. After that, the entry belongs to Ana, and its clock starts again. So nobody takes it away from her at once.

**How long should you wait?** Much longer than your slowest job. If a job takes 90 seconds and you take over after 60, two healthy workers do the same job at the same time.

## visual: Crash at the worst moment

:::lab messaging recovery

1. Let `ana` read one, and press "Work, crash before XACK". Press "XAUTOCLAIM after 60 s" on `ben`. Nothing. Press "Wait a minute", and try again.
2. Press "Work and XACK" on `ben`. How often was order 1 paid?
3. Press "Reset", tick "Workers write down which orders are paid", and do it all again. What does Ben do this time?
4. Press "Reset". Let `ben` finish all three orders. Press "XADD a broken order", and let him read it and work on it. Then press "XNACK FAIL" and "XAUTOCLAIM after 60 s" by turns, three times each, and then "Give up after 3 tries". Where is the order now?

:::reveal What you should see
1. After a minute, Ben gets entry 1-0. It was given out twice now.
2. Twice.
3. He sees that order 1 is already paid. He skips it and says `XACK`.
4. It's in another stream for broken orders, and the group can go on.
:::

## concept: The entry that breaks everything

Some entries fail every time, for example because a field is missing. A worker crashes on it, the next one takes it over and crashes too, and so on, forever.

Redis counts how often an entry was given out. But it does nothing with this number. **Your program has to look at it:**

1. After, for example, five times, copy the entry into another stream, like `orders:broken`.
2. Say `XACK` for the original.
3. Tell a person. Somebody must look into this second stream, or orders get lost there.

## application: Make twice the same as once

This is the most important part of the lesson. Such a worker is called **idempotent**: doing it twice has the same effect as doing it once.

- **Give each job an ID** that comes from the sender, like the number of the order. The ID of the stream isn't enough, because a sender that repeats creates two entries.
- **Write down the ID together with the work.** In PostgreSQL: a table with a unique ID, in the same transaction as the payment. If the ID is already there, the work is done. Then only say `XACK`.
- **Is the work in Redis?** Then do both in one [script](/learn/lua-eval).
- **Some work does no harm anyway.** Setting the status to "paid" twice is fine. Adding 10 twice isn't.

**The sender has the same problem.** If the answer to `XADD` gets lost, it doesn't know whether to send again. Since Redis 8.6, it can add an ID of its own:

```redis
XADD orders IDMP shop-1 order-1001 * total 49
```

If the same ID comes again from `shop-1`, Redis adds nothing and gives back the first entry. It remembers the last 100 IDs of each sender, for 100 seconds. In the lab, try "Send the last order again", with and without IDMP.

:::note trap
IDMP helps only against a double entry in the stream. Your worker can still get the same entry twice. So you need both.
:::

## internals: Two orders in one group

This part is for people who like to read code. You don't need it for the questions.

- `xautoclaimCommand()` goes through the pending entries by their ID, and takes over at most 100 in each call. If an entry was deleted from the stream, it also takes it off the list.
- Since 8.4 there is a second order: by the time when they were given out. So `XREADGROUP ... CLAIM 60000` finds the oldest ones at once. It gives you old pending entries first, and then new ones.
- With `XNACK`, a worker gives an entry back on purpose. It goes to the front, and somebody else can take it without waiting.

`XPENDING` and `XAUTOCLAIM` work since Redis 6.2 in the form that you see here. `CLAIM`, `IDMP` and `XNACK` need newer versions. For them, the lab follows the source code of 8.12.2.

## check: Check yourself

:::quiz
? You move XACK before the payment, so that nobody pays twice. What have you changed?
- [ ] Now each order is paid exactly once
- [x] No order is repeated, but a crash can now lose one
- [ ] Nothing
> After XACK, nobody gets the entry again, even if the work was never done.
? Your jobs take up to two minutes. Another worker takes over after 30 seconds. What happens?
- [ ] Redis asks the first worker whether it's still alive
- [x] Healthy workers lose their jobs, and the jobs are done twice
- [ ] Redis refuses, because the first worker is still connected
> Redis knows only the time since the entry was given out.
? A worker writes the number of the order and the payment into PostgreSQL, in one transaction. The number is unique. Then it crashes before XACK. What happens next?
- [x] The entry comes again, the number is already there, and nobody pays twice
- [ ] The customer pays twice
- [ ] The entry is lost
> This is an idempotent worker. The second one only says XACK.
:::

## challenge: Follow one entry

:::challenge entry-life

## next: Messages in a cluster

A stream lives on one server. But a normal PUBLISH goes to all servers of the cluster. The next lesson shows how to avoid that.

## refs
- src: t_stream.c xautoclaimCommand | Takes over old pending entries
- src: t_stream.c xnackCommand | Gives an entry back
- src: stream.h streamNACK | Who has it, since when, how often
- doc: https://redis.io/docs/latest/commands/xautoclaim/ | XAUTOCLAIM
- doc: https://redis.io/docs/latest/develop/data-types/streams/idempotency/ | IDMP, step by step
- doc: https://redis.io/docs/latest/commands/xpending/ | XPENDING
