---
title: Using expiry in a real system
minutes: 11
summary: Two things are different in a real system. If many keys expire at the same moment, your database gets too many questions at once. A small random time for each key prevents this. And if there are copies on other servers, only the main server deletes expired keys. The copies wait until it tells them.
versions: The rules in this lesson are the same in Redis 7 and 8.
objectives:
- Spread the expiry of many keys with a small random time
- Say who deletes an expired key when there are copies on other servers
- Say what happens to the time during a restart
concepts:
- TTL
- Jitter
- Cache
- Primary
- Replica
- Append-only file
---
## problem: Every hour, the database is slow

At midnight, a program saves 100,000 product pages in the cache, each for one hour. At one o'clock the database gets 100,000 questions at once and becomes very slow. The pages are saved again, and at two o'clock it happens again.

Nothing is broken. All keys do exactly what they were told.

## concept: Add a small random time

The problem at one o'clock has a simple reason. All keys were saved at the same time with the same TTL, so they also expire at the same time. After that, every visitor gets a [[miss]], and all the questions go to the database.

The solution is to give each key a slightly different TTL. The small random time is called [[jitter]]:

```js
const ttl = 3600 + Math.floor(Math.random() * 300);
await redis.set(key, value, { EX: ttl });
```

Each key now lives for 3,600 seconds plus a random 0 to 299 seconds.

**An example with numbers.** You save 30,000 keys at once.

- **Without jitter:** all 30,000 expire in one second.
- **With 300 seconds of jitter:** they expire over 300 seconds. That is 30,000 ÷ 300 = 100 keys in each second. The database can handle that.

## visual: With and without jitter

:::lab expiration jitter

1. Look at the chart. "Random extra time (jitter)" is 0%. How many keys expire in the worst second?
2. Move the jitter to 20%. What happens to the high bar?
3. Move "Keys saved at the same moment" to 5000. How much jitter do you need to stay below 200 in each second?

:::reveal What you should see
1. All 1,000 keys expire at 60 seconds, in one second.
2. There are many bars side by side instead of one. Each key lives between 60 and 72 seconds. The highest bar now stands for only about 100 keys in one second.
3. About 50%. Then 5,000 keys expire over 30 seconds, which is about 167 in each second. The busiest second has a few more.
:::

## concept: Only the primary deletes

Many systems have more than one Redis server. One of them, the [[primary]], accepts the changes. The others are [[replicas|replica]]. They keep a copy.

What if each server deleted expired keys by itself? The clocks of two computers are never exactly the same. For a short time, one server would have a key, and the other would not. So Redis has a clear rule:

- **The primary deletes** the expired key, as you saw in [an earlier lesson](/learn/expiration-lazy-active). Then it sends the command `DEL` to all replicas.
- **A replica waits** for this `DEL`. Until then, the key stays in its memory.
- **But a replica also looks at the time.** If somebody asks it for an expired key, it answers `(nil)`. So nobody gets an old value there either.

The [[append-only file]] also gets the `DEL`. And it stores the moment of expiry as a time of day, not as a number of seconds. An example: at 12:00 you save a key for 60 minutes. The file says "expires at 13:00". If the server stops and starts again at 12:50, the key lives for 10 more minutes, and not for another 60.

## application: What to check in your own system

- **Do many keys get the same TTL at the same moment?** Add a small random time. This is typical after a restart, after a big import, and for programs that run every hour.
- **Is one key very popular?** Then one expired key is enough to send many questions to the database. [[Jitter]] doesn't help here. One program should make the page again while the others wait.
- **Do you read from replicas?** You never get an expired value there. But the count of `DBSIZE` can be higher than on the primary.
- **Do keys stay forever by mistake?** `INFO keyspace` shows how many keys have an end: `db0:keys=5000,expires=4800`. If the difference grows every day, some program forgets the TTL.

## performance: Large values

When a very large key expires, the main thread has to free its memory. A hash with a million fields can take a noticeable time. With the setting `lazyfree-lazy-expire yes`, a background thread does this work. Redis then sends `UNLINK` to the replicas, and not `DEL`.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `deleteExpiredKeyAndPropagate()` deletes the key and tells the replicas and the append-only file.
- `expireIfNeeded()` has a special path for replicas: it reports the key as expired but doesn't delete it.
- When Redis loads a [[snapshot]] after a restart, it leaves out keys whose time is already over. A replica loads them, and waits for its primary.

## check: Check yourself

:::quiz
? You save 10,000 keys at once, each with a TTL of 600 seconds. What is the danger?
- [ ] Redis can't store so many keys with a TTL
- [x] They all expire together, and all questions go to the database at the same moment
- [ ] The keys expire too early
> Add a random time to each TTL, and the questions are spread over a longer time.
? The time of a key is over, but the primary hasn't deleted it yet. What does a GET on a replica answer?
- [ ] The old value
- [x] (nil)
- [ ] An error
> The replica looks at the time too. It only leaves the deleting to the primary.
? At 12:00 you save a key for 60 minutes. The server is off from 12:10 to 12:40. When does the key expire?
- [x] At 13:00
- [ ] At 13:30
- [ ] At 13:40, because the time starts again
> Redis stores the moment and not the time that is left. It doesn't matter how long the server was off.
:::

## challenge: How many keys expire in one second?

:::challenge jitter-maths

## next: What is left after a restart?

You know how long keys live, and who deletes them. But all of this is in memory, and memory is empty after a restart. The next lesson begins the part about files on the disk. It shows how Redis saves all its data to one file.

## refs
- src: db.c deleteExpiredKeyAndPropagate | Deletes the key and tells the others
- src: db.c expireIfNeeded | What a replica does with an expired key
- src: rdb.c rdbLoadRioWithLoadingCtx | Leaves out expired keys when it loads a snapshot
- doc: https://redis.io/docs/latest/commands/expire/ | EXPIRE, with a part about replicas and the append-only file
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/replication/ | Replication, with a part about expired keys
