---
title: Redis as a cache, or as the main database
minutes: 14
summary: The most common way to use Redis is as a cache. Your database keeps the real data, and Redis keeps a copy of what people ask for often. Whether this helps depends on how often the copy is there when you need it. You can also keep data only in Redis, but then you have to think about crashes and memory yourself.
objectives:
- Follow a read and a write through a cache
- Calculate the average time of a read with a cache
- Say what each design loses when a server stops
concepts:
- Cache
- Cache-aside
- Hit
- Miss
- Hit rate
- TTL
- Stale read
- Cold cache
---
## problem: The product page

A shop shows product pages. Most visitors look at a few popular products. Prices change now and then. There are three ways to build it:

1. **PostgreSQL only.** Every page view asks the database.
2. **PostgreSQL with Redis as a cache.** Redis keeps a copy of the popular products. The database has the real data.
3. **Redis only.** The products are in Redis and nowhere else.

## concept: How a cache works

The most common pattern is called **cache-aside**. Your program talks to both servers.

**When somebody reads:**

1. Ask Redis first: `GET product:7`. If the answer is there, use it. This is a **hit**.
2. If it isn't there, this is a **miss**. Ask PostgreSQL.
3. Then save a copy in Redis for the next visitor: `SET product:7 20 EX 60`. `EX 60` means that Redis deletes the copy after 60 seconds. This time is called the [[TTL]].

**When the price changes:**

1. Change it in PostgreSQL first.
2. Then delete the copy in Redis: `DEL product:7`. The next visitor gets a miss and fetches the new price.

Try it step by step:

:::lab architectures flow

1. Press "Read product 7", then "Next step" until the end. Do it a second time. How many trips did each read need?
2. Press "Raise its price", then read again. Why does this read need three trips?
3. Press "Another program changes the price", then read again. What does the page show?

:::reveal What you should see
1. The first read is a miss and needs three trips: ask Redis, ask PostgreSQL, save the copy. The second read is a hit and needs one.
2. The copy was deleted when the price changed. So the program has to fetch the new price.
3. The page shows the old price. The other program changed only the database and did not delete the copy in Redis. This is called a **stale read**. The wrong price stays until the 60 seconds are over.
:::

## example: Why delete the copy, and not change it?

You could also write the new price into Redis. But look what can happen when two programs change the price at almost the same time:

| Time | Program A | Program B | PostgreSQL | Redis |
|---|---|---|---|---|
| 1 | Sets the price to 21 | | 21 | 20 |
| 2 | | Sets the price to 25 | 25 | 20 |
| 3 | | Writes 25 to Redis | 25 | 25 |
| 4 | Writes 21 to Redis | | 25 | **21** |

The real price is 25, but Redis now has 21, and visitors see the wrong price. If both programs only delete the copy, the next visitor fetches 25. Deleting is the safer habit.

## experiment: Compare the three designs

The lab sends the same 400 requests to each design. The times are examples, so set them to what you know from your own system. The time a copy lives is counted in requests here, not in seconds: 60 means that a copy is deleted after 60 more requests. "Popular products get more visits" is 0 if all products are equally popular, and 1 if almost everybody looks at the same few.

:::lab architectures compare

1. Look at the average times. Which design is the slowest?
2. Set "A copy lives for (requests)" to 1. What happens to "Reads answered by the cache"?
3. Press "Reset". Set "Reads" to 50%, so that half of the requests change a price. Is the cache still useful?
4. Press "Reset". Now half of the prices are changed by another program that doesn't know the cache: set "Price changes by another program" to 50%. How many visitors see an old price?

:::reveal What you should see
1. PostgreSQL alone. With the first settings the cache answers about 6 of 10 reads, so the average is a little more than half as long.
2. It drops to 0%. Every read asks Redis first, finds nothing and still has to ask the database. That is a little slower than having no cache.
3. Much less. Every price change deletes a copy, often before somebody has used it.
4. About 37 of the 400 requests get an old price. The cache can only be right if every program that changes the data also deletes the copy. A shorter life for each copy makes the problem smaller.
:::

## performance: The hit rate decides

The **hit rate** says how many of 100 reads the cache can answer.

**An example with numbers.** Redis needs 1 ms, the database needs 20 ms, and the hit rate is 80%. A hit costs one trip to Redis: 1 ms. A miss costs a trip to Redis, a trip to the database and a trip to Redis to save the copy: 1 + 20 + 1 = 22 ms.

```text
80 hits   × 1 ms  =  80 ms
20 misses × 22 ms = 440 ms
100 reads           520 ms, so 5.2 ms on average
```

Almost all of the time goes to the 20 misses. A faster Redis would not help much. A higher hit rate would.

There is also a danger. Say your database gets only 1 of 100 reads, because the cache answers the rest. If the cache is suddenly empty, the database gets 100 times as many reads. Can it handle that?

## experiment: When a server stops

Here the same requests run again. After half of them, one server stops.

:::lab architectures failure

1. Choose "Redis restarts" and look at "PostgreSQL with Redis as a cache". Is any data lost? What happens to the number of database queries?
2. Now look at "Redis only" in the table. Move "Requests not yet saved to disk" between 0 and 200.
3. Choose "PostgreSQL stops". Which design can still answer some reads?

:::reveal What you should see
1. No data is lost, because the real data is in PostgreSQL. A cache is often not saved to disk, so in this lab it is empty after the restart. The database gets many more queries until the copies are back. An empty cache is called a **cold cache**.
2. Everything that was not on the disk yet is lost. In a real server this depends on how often you save. You choose that in modules 13 and 14.
3. The design with the cache. It can answer from its copies until their time is over.
:::

## application: Can Redis be the only database?

Yes, for data that you can lose or build again: who is online, counters for limits, live scores. For more important data, answer these questions first:

- **What may a crash lose?** With snapshots you lose everything since the last one. With the append-only file you usually lose about a second.
- **What if the whole computer is broken?** You can keep a copy on a second Redis server. But the copy is always a tiny moment behind, so the very last changes can be missing. [The lesson about failover](/learn/replication-failover) shows this.
- **What if the memory is full?** Redis can delete old keys to make room. That is fine for a cache. For a database it means that your data disappears. So keep the normal setting `maxmemory-policy noeviction`. Redis then never deletes keys to make room. New data is refused with an error until there is room.

## check: Check yourself

:::quiz
? A price changes in the database. Why do we delete the copy in Redis, and not write the new price there?
- [ ] DEL is faster than SET
- [x] Two programs that change the price at the same time could leave the older price in Redis
- [ ] Redis can't change a key that has a TTL
> If the copy is deleted, the next reader fetches the price that is really in the database.
? Your orders are only in Redis. The memory is full. What should Redis do?
- [ ] Delete the oldest orders to make room
- [x] Refuse new data with an error (the setting noeviction)
- [ ] Delete the orders that are used least
> An error is bad, but you notice it. Orders that disappear silently are worse.
? Redis is only a cache. It restarts and is empty. What is the danger?
- [ ] Customers lose their data
- [x] The database suddenly gets all the reads that the cache used to answer
- [ ] Redis refuses requests until it is full again
> The real data is safe in the database. The question is whether the database can handle so many reads.
:::

## challenge: Calculate the average

:::challenge hit-rate-maths

## next: Start your own Redis

This was the last lesson of module 1. You know what Redis is, what is inside it, when to use it and how a cache works. In module 2 you start your own Redis server and learn your first ten commands.

## refs
- src: evict.c performEvictions | What maxmemory does to your keys
- src: aof.c flushAppendOnlyFile | When a write reaches the file
- src: replication.c replicationFeedSlaves | Writes are sent on, without waiting
- doc: https://redis.io/docs/latest/develop/use-cases/cache-aside/ | Cache-aside, with code in several languages
- doc: https://redis.io/docs/latest/commands/set/ | SET and its expiry options
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | What each persistence setting can lose
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/replication/ | Replication is asynchronous by default
