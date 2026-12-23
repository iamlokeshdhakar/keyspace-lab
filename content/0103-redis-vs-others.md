---
title: Redis, PostgreSQL and Memcached compared
minutes: 11
summary: PostgreSQL keeps data safely on disk and can answer almost any question. Redis keeps data in memory, is very quick and can change lists and other types in one step. Memcached is simpler, only keeps values for a while and forgets everything when it stops. Many systems use two of them together.
objectives:
- Say what PostgreSQL, Redis and Memcached are each good at
- Say what each of them loses in a crash
- Choose one of the three for a simple case
concepts:
- PostgreSQL
- Memcached
- Cache
- Durability
- Write-ahead log
- Race condition
---
## problem: "Redis is faster, let's use it for everything"

Your team stores its data in PostgreSQL. A colleague says: "Redis is faster, let's replace PostgreSQL." Another says: "Memcached would be enough."

All three can save something under the name `user:42` and give it back. So how do you choose? You need to know what each one can do, and what happens to your data when something goes wrong.

## concept: The three side by side

- **PostgreSQL** is a general database. It keeps data in tables on disk and answers questions written in the language SQL.
- **Memcached** is a very simple server that is mostly used as a [[cache]]: it keeps values in memory for a while, so that they don't have to be calculated again.
- **Redis** is between the two. It keeps data in memory like Memcached, but it knows more kinds of data and can save them to disk.

| | PostgreSQL | Redis | Memcached |
|---|---|---|---|
| **What it stores** | Tables with rows | Texts, lists, sets and other types, each under a key | Values under a key. It doesn't look inside them |
| **Where the data is** | On disk | In memory, with a copy on disk | In memory only |
| **How you find data** | By any column, also by combining tables | By key. Search in the content is an extra part | By key |
| **After a crash** | Everything that was confirmed is still there | It depends on your settings (see below) | Everything is gone |
| **Who runs the requests** | One process for each connection | One main thread, so a slow command makes others wait | Several threads |
| **How much fits** | As much as the disk can hold | As much as the memory can hold | As much as the memory can hold |

None of them is "the best". PostgreSQL does more work for every change, and in return your data is very safe. Redis does less work and is quicker, and you choose how safe your data has to be.

## example: What does Redis lose in a crash?

Imagine that the power goes out at 12:00. It depends on your settings:

| Setting | What you have after the restart |
|---|---|
| No saving at all | Nothing |
| A snapshot now and then (the normal setting) | Everything up to the last snapshot, for example up to 11:15 |
| Write every change to a file, and put it on the disk once a second | Everything except about the last second |
| Write every change to a file, and put it on the disk before answering | Everything that got an answer. But every change takes longer |

You learn how to use these settings in modules 13 and 14.

## internals: Where the difference comes from

**PostgreSQL waits for the disk.** When you save something, PostgreSQL first writes a note about it to a file called the [[write-ahead log]]. It says "done" only when this note is on the disk. After a crash it can repeat the work from its notes. This waiting is the main reason why a small change takes longer than in Redis.

**Redis doesn't wait, unless you tell it to.** It changes the data in memory and answers. Saving to disk happens later.

**Memcached doesn't know what is inside a value.** Say you want to remove one entry from a list. With Memcached, your program does the work. `gets` and `cas` are two commands of Memcached:

```text
gets cart:7            read the whole list, with a version number
(your program removes the entry)
cas cart:7 ...         write the whole list back, if nobody else changed it
```

If somebody else was quicker, `cas` refuses and your program has to start again. With Redis, one command does it, inside the server:

```redis
LREM cart:7 1 "apple"
```

This removes one `apple` from the list `cart:7`. No other program can interfere.

Memcached has an advantage too. It uses several threads, so one server can use several processor cores. Redis runs its commands on one core. To use more, you start more Redis servers.

## application: Which one fits?

- **Records belong together and must follow rules.** For example, every order belongs to a customer, and an account must not go below zero. Use PostgreSQL. You can write down such rules there, and it checks them.
- **Many programs change parts of the same data.** For example, a list of jobs or a counter. Use Redis.
- **You only want to keep finished pages for a while.** Memcached does this well and is easy to run. Redis does it too. If you already have Redis, you don't need both.
- **The data must still be there after a crash.** PostgreSQL does this by default. Redis does it if you set it up. Memcached doesn't.

Many websites use PostgreSQL and Redis together: PostgreSQL for the data that must never be lost, and Redis for the data that is needed quickly.

## performance: Measure before you change something

"Redis is faster" is not always important. PostgreSQL also keeps often used data in memory, and finding one row by its number can take less than a millisecond. A report over ten million rows can take many seconds.

So measure first. If your database already answers in one millisecond, Redis saves almost nothing, and you have one more server to take care of.

## check: Check yourself

:::quiz
? Many servers change the same list. What does Redis do better than Memcached here?
- [ ] It needs no network
- [x] It changes the list itself, so nobody has to read the whole list and write it back
- [ ] It needs no memory
> Redis knows what a list is, so one command is enough.
? Redis runs with its normal settings and the power goes out. What can be lost?
- [ ] Nothing that was confirmed with OK
- [ ] Exactly one second of changes
- [x] Everything since the last snapshot
> With the normal settings, Redis only saves a snapshot now and then. Losing only about a second needs another setting, the append-only file.
? A small change takes longer in PostgreSQL than in Redis. What does PostgreSQL wait for?
- [ ] For other users to finish reading
- [x] For its note about the change to be on the disk
- [ ] For a copy of the whole table
> Because of this note, a confirmed change is still there after a crash.
:::

## challenge: Count the bytes

:::challenge visit-bytes

## next: What about your own data?

A table can compare three products, but it doesn't know your data. In the next lesson you describe your data and see whether Redis fits.

## refs
- src: server.c call | Where a command runs, on the main thread
- src: t_list.c lremCommand | An edit inside a list, in the server
- src: config.c configDefaultSaveParams | The snapshot rules you get without a configuration
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | Redis persistence options
- doc: https://redis.io/docs/latest/develop/data-types/compare-data-types/ | Choosing among the Redis types
- doc: https://docs.memcached.org/protocols/basic/ | Memcached: gets, cas, incr and prepend
- doc: https://docs.memcached.org/serverguide/performance/ | Memcached: threads
- doc: https://www.postgresql.org/docs/current/wal-async-commit.html | PostgreSQL: what COMMIT waits for
