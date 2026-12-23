---
title: What a transaction promises
minutes: 12
summary: People say that a Redis transaction is atomic. But this word can mean four different things. Nobody sees it half done, that's certain. But Redis takes nothing back, it doesn't know your rules, and an answer doesn't mean that the change is on the disk. After a crash, a transaction is there completely or not at all.
versions: The same in Redis 7 and 8.
objectives:
- Answer the four questions behind the word atomic
- Say what is left of a transaction after a crash
- Decide what belongs in Redis, and what in a database
concepts:
- Atomic
- Transaction
- Append-only file
- fsync
- Confirmed change
---
## problem: It said OK

You move 30 from Alice to Bob, with `MULTI` and `EXEC`. Two numbers come back. One second later the power goes off.

After the restart: do both have the new balance? Neither? Or only one of them?

"Redis transactions are atomic," somebody says. But that word doesn't answer the question.

## concept: Four questions

Think of a letter in which you order two things.

| Question | The letter | MULTI and EXEC |
|---|---|---|
| Can somebody see it half done? | Nobody reads half a letter | **No.** Nothing else runs in between |
| If one part fails, is the rest taken back? | One thing is sold out. Is the other one sent? | **It stays.** [Nothing is taken back](/learn/tx-multi) |
| Are my rules kept? | "Never more than 100 in total" | **Only if you check them,** with [WATCH](/learn/tx-watch) or [a script](/learn/tx-scripts) |
| Is it safe after the answer? | Did it arrive before the fire? | **It depends on your settings** |

People who work with databases know these four as ACID. In this order they are called isolation, atomicity, consistency and durability.

So Redis is very good at the first one, and it gives you the others only partly.

## example: Is it on the disk?

What happens to the answer "OK" after a crash depends on [how Redis saves your data](/learn/aof-fsync):

| Setting | What a crash can cost |
|---|---|
| No saving | Everything |
| Snapshots | Everything since the last one, often minutes |
| Log with `everysec` | About the last second |
| Log with `always` | Normally nothing that was answered |

A transaction isn't any safer here than a single command. But one thing is certain: it isn't cut in half. In the log, it stands between `MULTI` and `EXEC`. When Redis reads the log again and finds no `EXEC`, it leaves out the whole transaction.

## visual: Cut the log

The log of the lab has 184 bytes. The last 14 of them are the word `EXEC`.

:::lab transactions guarantees

1. Press "Move 30 from alice to bob". Set "Bytes that don't reach the disk" to 14. Press "Cut the power" and then "Start again". What are the balances?
2. Press "Move 30 from alice to bob" again, and do the same with 0 bytes.
3. Now something surprising. Press "Move 30 from alice to bob". Set the bytes to 20, cut the power and start again. Press "SET later 1". Then set the bytes to 0, cut the power and start again. Where is `later`?

:::reveal What you should see
1. 100 and 100, as before the payment. Only `EXEC` was missing, and Redis left out everything. Nobody has lost 30.
2. 70 and 130. The whole log was on the disk.
3. It's gone, although it got an `OK` and was on the disk. The next part explains why.
:::

## concept: The surprise, and how to avoid it

In step 3, the log was cut in the middle of a command. Redis removed this broken command. But the `MULTI` before it stayed in the log. The new `SET later 1` was written behind it. At the next start, Redis saw: `MULTI`, some commands, and never an `EXEC`. So it left out all of them, `later` too.

We saw exactly the same on a real server with Redis 7.0.15. In the source code of 8.12.2 this part looks the same, but we couldn't run it.

**What to do:** if the log of your server says `Truncating the AOF`, run this at once:

```redis
BGREWRITEAOF
```

It writes a new, clean log. In our test, `later` was still there after that.

This is rare. It needs a crash in the middle of a transaction, and a second restart before the next [rewrite](/learn/aof-rewrite).

## application: With several servers

- **Replicas** also get the transaction as a whole. Nobody sees half of it there either. But if the primary breaks before the copy has arrived, [the whole transaction is lost](/learn/cluster-limits), although it was answered. `WAIT` and `WAITAOF` [make this less likely](/learn/replication-wait).
- **In a cluster,** all keys must be in one slot. There is no transaction over several servers.

**What belongs where?**

| You need | Use |
|---|---|
| Nobody sees half of it | `MULTI`, or a script |
| A rule must always hold | A script, or `WATCH` |
| It must survive a crash | The log with `always`, or `WAITAOF` after the few important changes |
| Everything is taken back after a mistake | A database like PostgreSQL |
| Changes on several servers at once | A database that can do that |

For the money of a bank, use a database. For a cart, a counter or a waiting line, the promises of Redis are nearly always enough.

## internals: Who writes MULTI into the log?

This part is for people who like to read code. You don't need it for the questions.

While `EXEC` runs, Redis collects all changes. Then `propagatePendingCommands()` sends them on together. If there is more than one, it puts `MULTI` and `EXEC` around them. So even one command with several changes stands in the log like this.

`loadSingleAppendOnlyFile()` reads the log at the start. It remembers the place before each `MULTI`. If the file ends *between* two commands of a transaction, it cuts the log there, and everything is clean. If it ends *inside* a command, it cuts only after the last whole command. That's the difference in step 3.

With `aof-load-truncated no`, Redis doesn't start with a damaged log at all. Then you repair it yourself with `redis-check-aof`.

## check: Check yourself

:::quiz
? The log is written to the disk once in a second. The server crashes half a second after EXEC answered. What is certain?
- [ ] The transaction is there
- [x] It is there completely or not at all
- [ ] The first command is there, and the second may be missing
> Without EXEC in the log, Redis leaves out the whole transaction. Whether it reached the disk is a question of luck.
? What does WATCH add to MULTI?
- [x] The value on which you decided is still true
- [ ] A command that fails takes back the others
- [ ] The change is on the disk before you get the answer
> WATCH helps you to keep your own rules. It has nothing to do with taking back or saving.
? After a crash, the server log says "Truncating the AOF". What do you do?
- [ ] Nothing
- [x] Run BGREWRITEAOF
- [ ] Delete the append-only file
> A new log can't contain an open MULTI any more. Never delete the log, because it is your data.
:::

## challenge: What does it promise?

:::challenge tx-promises

## next: More about scripts

You have seen one small script. [The next module](/learn/lua-eval) goes deeper: how you write them, how Redis stores them, what functions are, and what to do when a script never ends.

## refs
- src: server.c propagatePendingCommands | Puts MULTI and EXEC around several changes
- src: aof.c loadSingleAppendOnlyFile | Reads the log, and cuts a damaged end
- src: multi.c execCommand | Runs the whole list
- src: redis.conf aof-load-truncated | Start with a damaged log, or not?
- doc: https://redis.io/docs/latest/develop/using-commands/transactions/ | What transactions promise
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | Saving, and damaged logs
