---
title: "WATCH: has somebody changed it?"
minutes: 12
summary: Two programs read the same balance, both decide that there is enough money, and both write. So one change gets lost. With WATCH, Redis tells you at the end whether somebody has changed the key since you looked. If so, nothing is written, and you try again.
versions: WATCH works in every version. SET with IFEQ came with Redis 8.4.
objectives:
- Recognize a lost change
- Write the loop with WATCH, MULTI and EXEC
- Say when WATCH is a bad choice
concepts:
- Transaction
- MULTI
- Race condition
- Lost update
- Optimistic locking
---
## problem: 130 from an account with 100

There are 100 in an account. Two programs want money at the same moment, one 80 and the other 50.

Both read the balance: 100. Both think: that's enough. Both write the rest. In the end 130 have been given out, and the balance says 50.

No command failed. The mistake is in between: when a program writes, the value that it has read is no longer true. This is called a **[[lost update]]**.

## concept: Look, decide, and ask at the end

You could lock the account until you're done. Then everybody waits, even if nobody else wants anything.

The other way is **[[optimistic|optimistic locking]]**. You hope that nobody disturbs you, and check it at the end. Think of a shared document. You work on your copy. When you save it, the program says: "Somebody has changed this document since you opened it." Then you look again.

In Redis, `WATCH` does this:

```text
WATCH balance
GET balance          "100"      now your program decides
MULTI
SET balance 20
EXEC                 (nil)      somebody changed it: nothing is written
```

If the answer is `(nil)`, begin again with `WATCH`. If not, everything was written, and nobody had come in between.

## example: How often does it go wrong?

We let several programs count up the same number, 4,000 times in total, on a real server (Redis 7.0.15):

| How | Programs at once | The number at the end | Tries |
|---|---|---|---|
| `GET`, then `SET` | 2 | 2,411 | 4,000 |
| `GET`, then `SET` | 8 | 796 | 4,000 |
| `GET`, then `MULTI`, `SET`, `EXEC` | 8 | 824 | 4,000 |
| With `WATCH` | 2 | **4,000** | 7,310 |
| With `WATCH` | 8 | **4,000** | 17,767 |
| `INCR` | 8 | **4,000** | 4,000 |

Three things to see here. Without a check, most of the changes are lost. `MULTI` alone doesn't help at all, because the reading happens *before* it. And `WATCH` is always right, but with many programs it needs many tries.

This test is as bad as it can be: all programs want the same key all the time. In a real shop, two people rarely use the same account at the same moment.

## visual: You decide who is next

:::lab transactions race

1. "GET, then SET" is chosen. Press "A sends GET balance", then "B sends GET balance". Then press "Finish" for A, and "Finish" for B. How much money was given out? What does the balance say?
2. Choose "MULTI alone", and press "A and B in turns, to the end". Did `MULTI` help?
3. Choose "WATCH". Send the first two commands of A. Press "Finish" for B, and then go on with A. What does its `EXEC` answer? What does A do then?
4. Set both amounts to 50, and press "A and B in turns, to the end".

:::reveal What you should see
1. 130, and the balance is 50. B wrote 100 - 50, although A had already taken 80.
2. No. Both had read 100 before they sent `MULTI`.
3. `(nil)`. A begins again, reads 50, and sees that 80 are too much.
4. Both get their money, and the balance is 0. They needed 3 tries in total, because one of them had to begin again.
:::

## application: Write the loop well

```python
while True:
    with r.pipeline() as p:
        try:
            p.watch("balance")
            balance = int(p.get("balance"))
            if balance < amount:
                return "not enough money"
            p.multi()
            p.decrby("balance", amount)
            p.execute()
            return "ok"
        except redis.WatchError:
            continue          # somebody was quicker, look again
```

- **First `WATCH`, then `GET`.** The other way round, a change between the two is never noticed.
- **Stop after some tries,** for example after ten, and wait a tiny random time between them.
- **Use one connection for the whole loop.** `WATCH` belongs to the connection. Good libraries take care of this.
- **Be quick between `WATCH` and `EXEC`.** Don't call another service there.

:::note trap
`WATCH` doesn't compare values. It only notices that somebody has written. If somebody writes the same value again, your `EXEC` also answers `(nil)`. We tried it.
:::

## concept: Often there is something simpler

- **Only counting?** `INCRBY` and `DECRBY` never lose a change. You need no `WATCH`.
- **One text, and Redis 8.4 or later?** `SET` can check the old value itself: `SET balance 20 IFEQ 100`. It writes only if the value is exactly 100. (Our test server is older, so we took this from the docs and the source code.)
- **Many programs want the same key?** Use [a script](/learn/tx-scripts). It never has to try again.

## internals: Who gets a mark?

This part is for people who like to read code. You don't need it for the questions.

Every database has a table with the name `watched_keys`. It says who is watching which key. If a command changes a key, `touchWatchedKey()` puts a mark on everybody who watches it: `CLIENT_DIRTY_CAS`. `execCommand()` looks for this mark, and answers `(nil)` if it's there.

So Redis never stores the old value. If a key expires while you watch it, that counts as a change too. `isWatchedKeyExpired()` checks it.

## check: Check yourself

:::quiz
? You watch a key. Another program sets it to the value that it already has. What does your EXEC do?
- [ ] It runs, the value is the same
- [x] It answers nil, and nothing is written
- [ ] It gives an error
> Redis only notices that somebody has written. It doesn't compare.
? A program sends GET, then WATCH, then MULTI, SET and EXEC. What is wrong?
- [ ] Nothing, the order doesn't matter
- [x] A change between GET and WATCH is not noticed
- [ ] GET ends the watching
> Always watch first, and read then.
? 500 programs change one key all the time, each with WATCH. What do you expect?
- [ ] Wrong values
- [x] Correct values, but very many tries
- [ ] An error from Redis
> While one writes, all the others have to begin again. A script or INCRBY is much better here.
:::

## challenge: Take money, and don't be fooled

:::challenge watched-withdrawal

## next: Send the thinking to Redis

With `WATCH`, your program thinks, and Redis checks at the end. What if Redis did the thinking too, in one step?

## refs
- src: multi.c watchForKey | Begins to watch a key
- src: multi.c touchWatchedKey | Marks everybody who watches it
- src: multi.c isWatchedKeyExpired | An expired key counts, too
- src: multi.c execCommand | Answers nil if there is a mark
- doc: https://redis.io/docs/latest/develop/using-commands/transactions/ | Transactions and WATCH
- doc: https://redis.io/docs/latest/commands/watch/ | WATCH
- doc: https://redis.io/docs/latest/commands/set/ | SET with IFEQ
