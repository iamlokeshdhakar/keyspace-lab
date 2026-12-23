---
title: Avalanche and penetration
minutes: 11
summary: In an avalanche, many keys expire at the same moment, or the whole cache is gone. In a penetration, people ask for things that don't exist, so the cache never helps. Give each key a slightly different time to live, save the answer "not there" for a short time, and use a Bloom filter.
versions: Bloom filters are part of Redis since 8.0. Before that they came as a module.
objectives:
- Tell a stampede, an avalanche and a penetration apart
- Spread the end of many keys over time
- Stop questions for things that don't exist
concepts:
- Cache avalanche
- Cache penetration
- TTL
- Bloom filter
- Hit rate
---
## problem: Exactly one hour after the update

Every time the team updates its program, the database is overloaded one hour later. Always exactly one hour.

The update fills the cache with 200 keys. All of them live for 3,600 seconds. So all 200 end in the same second.

## concept: Three ways to the same accident

Each time, the database suddenly gets what the cache had kept away:

| Name | What happens | Picture |
|---|---|---|
| **Stampede** | One busy key expires | Everybody runs to one shelf |
| **[[Avalanche|Cache avalanche]]** | Many keys expire together, or Redis starts empty | All shelves are empty at once |
| **[[Penetration|Cache penetration]]** | People ask for something that doesn't exist | People ask for a product that the shop never had |

The last one is special. For a product that doesn't exist, there is nothing that you could save. So every question goes to the database. A broken link does this, or a program that tries all numbers.

## visual: 200 keys end together

:::lab stampede avalanche

1. Look at the peak in the diagram, and at "Reads that gave up after 5 s".
2. Choose "Different times (±20%)".
3. Choose "A lock". Is it better or worse than different times?

:::reveal What you should see
1. 2,879 queries, and the database can do only 100 in a second. 2,329 readers gave up.
2. 621 queries, spread over several seconds. The slowest reader waited for 0.16 seconds.
3. 483 queries, but still all at the same time. The slowest reader waited for almost 2 seconds. A lock helps with one key, not with 200 at once.
:::

## example: A different time for each key

One line is enough. Add a bit of chance to the time to live:

```python
import random
ttl = 3600 + random.randint(-720, 720)     # 48 to 72 minutes
r.set(f"product:{id}", data, ex=ttl)
```

Now the 200 keys end within 24 minutes, and not in one second. This is called jitter.

What if Redis starts empty, for example after a crash without a saved file? Then different times don't help. Fill the cache slowly before you let all visitors in. Start with the most important keys.

## visual: Ask for things that don't exist

Now 20% of the reads ask for things that don't exist.

:::lab stampede penetration

1. Look at the number of database queries.
2. Set "Save the answer 'not there'?" to "Yes".
3. Set "Which missing things?" to "Always different ones".
4. Turn on the Bloom filter.

:::reveal What you should see
1. 12,713 queries. The database has no chance.
2. 490 queries. There are only 20 different missing things, so Redis soon knows all of them.
3. 12,713 again. Each missing thing is new, so the saved answers are never used.
4. 200 queries. The filter stops 99 of 100 questions for missing things.
:::

## concept: Say "not there" quickly

**1. Save the answer "not there".** If the database finds nothing, save a small mark for a short time:

```redis
SET product:999999 "none" EX 30
```

Keep the time short. If somebody creates the product, it must appear soon.

**2. Check the question first.** Is `product:-5` or `product:abc` possible at all? If not, don't ask anybody.

**3. Use a [[Bloom filter]].** It is a very small list of all things that exist. If it says "no", the answer is certainly right. If it says "yes", it is wrong now and then, for example in 1 of 100 cases.

```redis
BF.RESERVE products 0.01 1000000     # wrong in 1%, room for a million
BF.ADD products 17
BF.EXISTS products 999999            # 0 = certainly not there
```

[The lesson about Bloom filters](/learn/probabilistic) shows how this works.

## application: A checklist for every cache

- **Times to live:** always with a bit of chance.
- **Busy keys:** a lock or the old value, as in the last lesson.
- **Missing things:** save "not there" for 30 to 60 seconds.
- **The database:** allow only as many queries at the same time as it can handle.
- **A restart of Redis:** use a snapshot or the log, so that the cache isn't empty.
- **An alarm** on the [[hit rate]]. If it falls from 99% to 90%, the database gets ten times as much work.

:::note trap
99% and 90% sound similar. But with 99%, 1 of 100 reads goes to the database. With 90% it is 10 of 100. Always calculate with the part that misses.
:::

## internals: When keys expire together

This part is for people who like to read code. You don't need it for the questions.

Redis itself also feels an avalanche. `activeExpireCycle()` in `expire.c` looks for expired keys ten times in a second. If many keys are over, it works longer, up to a quarter of the time. So also Redis gets a bit slower at this moment.

`INFO stats` shows it. `expired_keys` jumps up, and so does `expired_time_cap_reached_count`.

## check: Check yourself

:::quiz
? 5,000 keys were saved at the same time, each with exactly one hour to live. What do you change?
- [ ] A longer time to live
- [x] A slightly different time for each key
- [ ] A lock for each key
> A longer time only moves the accident to later. Different times spread it.
? Somebody asks for a million different products that don't exist. What helps?
- [ ] Save "not there" for each of them
- [ ] A lock
- [x] A Bloom filter
> No question comes twice, so saved answers are useless. They would even fill the memory.
? The hit rate falls from 98% to 96%. How does the work for the database change?
- [ ] 2% more
- [x] Twice as much
- [ ] Nothing changes
> Before, 2 of 100 reads went to the database. Now it is 4 of 100.
:::

## challenge: Which accident is it?

:::challenge which-miss

## next: No room for more clients

These accidents hit the database. The next one hits Redis itself, although it has almost nothing to do.

## refs
- src: expire.c activeExpireCycle | Looks for expired keys
- src: db.c keyIsExpired | An expired key is simply not there
- doc: https://redis.io/docs/latest/develop/data-types/probabilistic/bloom-filter/ | Bloom filter
- doc: https://redis.io/docs/latest/commands/set/ | SET with EX
- doc: https://redis.io/docs/latest/commands/bf.reserve/ | BF.RESERVE
