---
title: "MULTI and EXEC: several commands as one"
minutes: 11
summary: MULTI tells Redis to collect your commands, and EXEC runs them all in one go. No other client can come in between. If one command has a mistake that Redis sees at once, nothing runs. If a command fails while it runs, all the others still count. Redis never takes anything back.
versions: The same in every version.
objectives:
- Put several commands into one transaction
- Say what is left after each of the two kinds of mistakes
- Decide when you need a transaction and when you don't
concepts:
- Transaction
- MULTI
- Atomic
- Pipelining
- Main thread
---
## problem: Half a payment

Alice gives Bob 30. Your program takes 30 from one key and adds it to the other:

```redis
DECRBY alice 30
INCRBY bob 30
```

Between these two lines, any other program may look. It sees that 30 are missing. And if your program crashes right there, they stay missing for ever.

## concept: Collect first, then run

A [[transaction]] in Redis has three commands:

- **[[MULTI]]:** "From now on, only collect my commands." Redis answers each one with `QUEUED`.
- **EXEC:** "Now run them all." You get all the answers at once.
- **DISCARD:** "Forget them."

It's like a shopping list. You write down one thing after another, and nothing happens. Then you give the whole list to somebody, and they do all of it without a break.

You get two promises:

1. **Nobody comes in between.** While `EXEC` runs, no command of another client runs.
2. **All or nothing, if the connection breaks.** Without `EXEC`, nothing has happened.

## example: The payment, done right

This is from a real server:

```text
> MULTI
OK
> DECRBY alice 30
QUEUED
> INCRBY bob 30
QUEUED
> EXEC
1) (integer) 70
2) (integer) 130
```

Look at the third line: you don't see the new balance yet. The answers come only with `EXEC`. So inside a transaction you **can't read a value and then decide.** [The next lesson](/learn/tx-watch) shows how you do that.

## concept: Two kinds of mistakes

| When does Redis notice it? | Example | What does EXEC do? |
|---|---|---|
| While it collects | The command doesn't exist, or a part is missing | Nothing runs. The answer is `EXECABORT` |
| While it runs | `INCRBY` on a list | The others all run. Only this one gives an error |

The second row surprises many people. In PostgreSQL, one mistake takes back the whole transaction. **Redis takes nothing back.**

Why not? Redis would have to keep the old version of everything that a transaction changes. That costs memory and time in every transaction. And such mistakes are nearly always bugs in a program. You find them when you test.

## visual: Make two mistakes

:::lab transactions guarantees

1. Press "Move 30 from alice to bob". Read the four answers, and then the log on the disk.
2. Choose "A command is incomplete", and press the button again. What happened to the correct command?
3. Choose "bob is a list", and press the button again. Alice has paid. Who got the money?

:::reveal What you should see
1. 70 and 130. In the log, the two changes stand between `MULTI` and `EXEC`. So a restart or a replica also gets both or none.
2. It didn't run. Redis noticed the mistake while it was collecting, so `EXEC` answers `EXECABORT`.
3. Nobody. Alice has 70, and Bob's key gave the error `WRONGTYPE`. 30 have disappeared.
:::

:::note trap
In the third case, `EXEC` itself works. The error is only one of the answers in the list. Some libraries turn it into an exception, and others just hand you the list. Try it once with yours.
:::

## application: When do you need it?

**Yes:**

- Two keys that must change together: an order, and the list of all orders.
- Reading several keys as they were at one moment.

**No:**

- **One command alone** is always complete. `INCR` or `SET price 5 EX 60` need no transaction.
- **The next step depends on an answer.** You need [WATCH](/learn/tx-watch) or [a script](/learn/tx-scripts).
- **It's only about speed.** Then a [pipeline](/learn/net-pipelining) is enough. It saves the trips too, but other clients can come in between.

In a [cluster](/learn/cluster-slots), all keys of a transaction must be in the same slot.

## performance: Everybody else waits

One transaction with a hundred quick commands is no problem. But ten thousand commands, or one that reads a huge set, stop [all other clients](/learn/loop-head-of-line) until it's done.

Send all lines together. Otherwise each one makes its own trip through the network, and here that's four trips instead of one. Most libraries do this for you when you use a pipeline with transactions.

Commands that wait, like `BLPOP`, don't wait inside a transaction. If the list is empty, they answer at once with nothing.

## internals: A list and a mark

This part is for people who like to read code. You don't need it for the questions.

After `MULTI`, `processCommand()` doesn't run your commands. It gives them to `queueMultiCommand()`, which puts them into a list. Before that, Redis checks each one. If a check fails, `flagTransaction()` puts a mark on the client.

`execCommand()` first looks for this mark. If it's there, the answer is `EXECABORT`. If not, it runs the list from top to bottom. It never asks whether a command has worked.

## check: Check yourself

:::quiz
? Between MULTI and EXEC you send SET a 1, then LPUSH a x, then SET b 2. What do you find afterwards?
- [ ] Nothing has changed, because one command failed
- [x] a is 1 and b is 2
- [ ] Only a is set, because Redis stopped at the mistake
> LPUSH doesn't work on a text, but Redis notices that only while it runs. The others count.
? After MULTI you type INCRR hits by mistake. Redis answers with an error. You go on and send EXEC. What happens?
- [ ] The correct commands run
- [x] Nothing runs, the answer is EXECABORT
- [ ] Redis asks you to type it again
> Redis knew about the mistake before EXEC.
? Can you read a balance after MULTI, and then decide what to do next?
- [ ] Yes, GET answers as always
- [x] No, GET answers only QUEUED
- [ ] Yes, but only on the primary
> The values come only with EXEC. Then everything is already decided.
:::

## challenge: What is left?

:::challenge tx-what-is-left

## next: First read, then decide

You can change several things as one step now. But what if you have to read a value first, and somebody changes it in the meantime?

## refs
- src: multi.c queueMultiCommand | Collects a command
- src: multi.c flagTransaction | Remembers a mistake
- src: multi.c execCommand | Runs the whole list
- src: server.c processCommand | Collect it, or run it?
- doc: https://redis.io/docs/latest/develop/using-commands/transactions/ | Transactions
- doc: https://redis.io/docs/latest/commands/exec/ | EXEC
