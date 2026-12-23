---
title: When to use Redis, and when not to
minutes: 11
summary: Redis is a good choice when the data fits in memory, you look it up by its name, and losing the last few changes is not a disaster. Five simple questions tell you whether that is true for your data.
objectives:
- Ask five questions about your data before you choose Redis
- Estimate how much memory your data needs
- Say why Redis is the wrong choice for some data
concepts:
- Overhead
- Snapshot
- Append-only file
- Secondary index
- Rollback
---
## problem: Easy to start, expensive to change

It is easy to put data into Redis. Problems often show up months later:

- The data has grown and no longer fits in memory.
- The boss wants a report that nobody planned for, and Redis can't answer the question.
- The server crashes, and the last orders are gone.

These are not mistakes in Redis. It was simply the wrong place for that data. Five questions show it before you start.

## concept: Five questions

1. **Does it fit in memory?** Multiply the number of things by the size of each one. Add some extra, because Redis needs memory to manage each key.
2. **What may be lost in a crash?** With an [[append-only file]] (Redis writes down every change) it is usually about the last second. With only a [[snapshot]] now and then, it is everything since the last one. With the normal settings that can be up to an hour.
3. **How will you look for the data?** If you always know the key, Redis is great. If people often ask new questions, such as "all customers in Pune who bought something in May", a database with SQL is better.
4. **Does one record depend on another?** For example, an order needs a customer that exists. Redis doesn't check such rules. It also can't undo a group of changes when one of them fails. This undo is called a [[rollback]].
5. **What do you win?** If your database answers in 2 ms today, Redis can hardly make it better. If it needs 200 ms, it can. For new things, such as a counter, ask how much work Redis saves you.

Redis fits if the first four answers are no problem and the fifth shows that you win a lot of time.

## example: Does it fit?

You want to keep 5 million login sessions. One session has 300 bytes.

- The data itself: 5,000,000 × 300 bytes = 1.5 GB.
- Each session also has a name, for example 20 letters, and Redis adds some bytes to manage it. The lab in this lesson calculates 368 bytes for one session. That makes about 1.8 GB.
- Redis also needs some free memory while it works and saves. A quarter is a good start. So you need a server with at least 2.5 GB for Redis.

For very small values the extra part is much bigger. The key `user:1` with the value `John` has only 10 letters, but it needs at least 48 bytes. A billion such keys need 48 GB.

## experiment: Try it with your own data

:::lab fit

The three boxes at the bottom show three designs. A ✓ is good, and a ✕ is a problem.

1. Press each of the examples at the top. For each design that says "Has a problem", find the line with the ✕.
2. Choose "Live leaderboard" and raise the number of items. When does it no longer fit in memory?
3. Choose "Product catalogue". What would have to change so that Redis could be the only place for this data?
4. Choose "Login sessions" and set "The database needs today" to 2 ms. What does the lab recommend now?

:::reveal What you should see
1. For "Payments ledger", for example, Redis alone has several problems: the data needs too much memory, nothing may be lost, and people keep asking new questions.
2. With 8 GB of memory and small values, at about 84 million items.
3. Everything with a ✕: more memory, some data may be lost, you look it up in known ways, and the records don't depend on each other. For a shop's products that is not realistic.
4. The database alone. It is already quick, so there is almost nothing to win.
:::

## internals: Why Redis has these limits

**Memory.** Redis keeps everything in memory, and each key has a small description next to its value. You will count these bytes yourself in [the lesson about memory](/learn/memory-key-cost).

**Questions.** The basic commands of Redis find a key only by its name. They don't know which users live in Berlin. You can keep a second list for that yourself, for example a set called `users:berlin` with the numbers of these users. This is called a [[secondary index]]. But then your program has to update that set every time somebody moves. PostgreSQL does this work for you. Since version 8, Redis has an extra part called Redis Search that can do it too, for a price in memory. It is not a topic of this module.

**Safety.** Redis answers as soon as the change is in memory. The files on disk and the copies on other servers follow a moment later. This makes Redis quick. It also means that a crash at the wrong moment can lose the last changes.

## application: Good and bad uses

| Good for Redis | Why |
|---|---|
| Login sessions, shopping carts | You know the key, and they are needed on every page |
| Counters, limits such as "10 tries a minute" | They change all the time |
| High scores, job queues | Redis has a type that does exactly this |
| A cache for popular pages | The real data is safe in another database |

| Not good for Redis alone | Why |
|---|---|
| Accounts, orders, payments | Nothing may be lost, and the records depend on each other |
| Ten years of old events | Too big for memory, and rarely read |
| Reports with new questions every week | SQL is made for new questions. Redis is made for quick answers to known ones |
| Photos and videos | Big files fill the memory and slow down everybody else |

Many systems use both. PostgreSQL keeps the orders. Redis keeps the cart, the session and the list "most viewed today".

## performance: A second system also costs something

Redis is one more server that you have to run, watch and update. And if the same data is in two places, the two copies can be different. Before you add Redis, try the simple things. Often the real problem is a missing index in your database. An index is an extra sorted list with which the database finds a row quickly, like the index at the end of a book.

Write down what you expect, for example "the product page gets faster, from 200 ms to 50 ms". Measure it afterwards.

## check: Check yourself

:::quiz
? You store 500 million small values. All the texts together are 5 GB. Is a server with 8 GB of memory enough?
- [ ] Yes, 3 GB stay free
- [x] No, because Redis needs extra memory for every key
- [ ] Yes, Redis moves old keys to the disk
> One key with such a small text needs about 56 bytes. 500 million × 56 bytes is 28 GB.
? Which sentence is a reason not to keep the data only in Redis?
- [ ] "We always look for it by its session number"
- [ ] "We don't need it after an hour"
- [x] "Every month the finance team asks a new question about it"
> Redis is made for finding data by its key. For new questions, a database with SQL is much better.
:::

## challenge: Place the data

:::challenge place-the-data

## next: See the designs at work

You know which designs are possible. The next lesson sends the same requests through all three and shows how fast they are and what happens when a server stops.

## refs
- src: object.c kvobjCreateEmbedString | A small key and its value in one allocation
- src: db.c lookupKey | Finds a key by its name, and only by its name
- doc: https://redis.io/docs/latest/develop/get-started/faq/ | Memory footprint, and data larger than memory
- doc: https://redis.io/docs/latest/develop/clients/patterns/indexes/ | Keeping secondary indexes by hand
- doc: https://redis.io/docs/latest/develop/ai/search-and-query/ | The query engine
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/ | Memory optimization
