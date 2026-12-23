---
title: Living with a full cache
minutes: 10
summary: A cache that is always full is normal. The question is whether Redis deletes keys that nobody needs, or keys that people still ask for. Two numbers together give the answer. This lesson shows how to read them, how to choose the limit, and how to keep the deleting quick.
versions: The settings in this lesson have the same names and default values in Redis 7 and 8.
objectives:
- Tell from two numbers whether a cache is too small
- Choose a value for maxmemory
- Keep eviction from slowing down your clients
concepts:
- Eviction
- Hit rate
- maxmemory
- Background thread
- Replica
---
## problem: 40,000 deleted keys in an hour

A new colleague looks at the cache and is worried. The memory is full, and Redis has deleted 40,000 keys in the last hour. "We are losing data! We need a bigger server."

Is that true?

## concept: Two numbers together

A cache is like a small shelf next to your desk. It is always full, and that is fine. When you put a new book there, an old one goes back to the library. This is a problem only if you soon need the same book again.

So look at two numbers in `INFO stats` together:

- `evicted_keys` counts the keys that Redis deleted to make room.
- The [[hit rate]] says how many reads find their key. You calculate it from `keyspace_hits` and `keyspace_misses`.

| Keys are deleted, and the hit rate | What it means | What to do |
|---|---|---|
| stays the same | Redis deletes keys that nobody needs | Nothing |
| falls | Redis deletes keys that people still ask for | More memory, less data, or another rule |

## example: Calculate the hit rate of one hour

The numbers count from the start of the server. So look at them twice, and subtract:

| | 10:00 | 11:00 | In this hour |
|---|---|---|---|
| `keyspace_hits` | 8,000,000 | 8,950,000 | 950,000 |
| `keyspace_misses` | 1,000,000 | 1,050,000 | 50,000 |
| `evicted_keys` | 300,000 | 340,000 | 40,000 |

There were 950,000 + 50,000 = 1,000,000 reads. 950,000 of them found their key. The hit rate is 95%.

If it was also 95% last week, the 40,000 deleted keys are no problem. The new colleague can relax.

## visual: How much does the number of keys matter?

:::lab eviction sampling

1. Look at the line "Checks 5 keys", and at the comparison with a perfect LRU at the bottom. How far are they apart?
2. Change "Page views" to 3000. Redis deletes many more keys now. Does the hit rate fall?

:::reveal What you should see
1. 73% against 74%. Redis can't do much better with this amount of memory. Only more room or a better fitting rule would help.
2. No, it rises a little. There are more deleted keys, but the popular products stay in the cache. So the number of deleted keys alone tells you little.
:::

## application: Choose the limit

- **Don't set `maxmemory` to all the memory of the computer.** Redis needs room for connections, for gaps and for saving to disk. A common start is 60 to 75% for a server that saves [[snapshots|snapshot]], and more if it doesn't.
- **On 64-bit systems the default is 0, which means no limit.** Then Redis takes memory until the operating system stops it. Always set a limit for a cache.
- **`maxmemory` limits `used_memory` and not [[RSS]].** [The lesson about gaps](/learn/memory-fragmentation) explains the difference.
- **Test a change.** Raise the limit by 10%, wait a day, and compare the hit rates. If nothing changes, the memory was not the problem.

## performance: Eviction costs time

The [[main thread]] deletes the keys. Once the memory is full, Redis has to delete an old key for almost every new one. That is extra work for every write.

**One very large value makes it worse.** To free a hash with a million fields, the main thread needs a noticeable time, and all clients wait. With the setting `lazyfree-lazy-eviction yes`, a [[background thread]] frees the memory instead.

**Sometimes a lot has to go at once.** This happens when you lower the limit, or when a big table grows. Then Redis works for at most half a millisecond, answers clients, and goes on. So the clients don't have to wait long. The setting is `maxmemory-eviction-tenacity`. It is normally 10. A higher number means longer pieces of work.

:::note
A [[replica]] doesn't delete keys to make room by itself. It waits until the primary tells it which keys are gone. So give a replica at least as much memory as its primary.
:::

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `evictionTimeLimitUs()` in `evict.c` turns the tenacity into a time: 50 microseconds for each point up to 10, so 500 for the default.
- If the time is up, `performEvictions()` starts a timer, `evictionTimeProc()`, which goes on between the commands.
- `total_eviction_exceeded_time` in `INFO stats` shows for how many milliseconds Redis was over its limit in total.
- `replica-ignore-maxmemory yes` is the setting that makes replicas wait for their primary.

## check: Check yourself

:::quiz
? A cache deletes 10,000 keys in an hour. The hit rate was 96% before and is 96% now. What should you do?
- [ ] Buy more memory
- [x] Nothing. Redis deletes keys that nobody asks for
- [ ] Change the rule to noeviction
> A full cache is normal. The hit rate tells you whether it hurts.
? In one hour there were 300,000 hits and 100,000 misses. What is the hit rate?
- [ ] 33%
- [ ] 67%
- [x] 75%
> 300,000 + 100,000 = 400,000 reads. 300,000 ÷ 400,000 = 75%.
? Why does Redis work for only half a millisecond when much has to be deleted?
- [x] So that the clients don't have to wait long
- [ ] Because the memory is free after this time
- [ ] To protect new keys
> The main thread also answers the clients. After the short piece of work it does that, and then it goes on deleting.
:::

## challenge: Is this cache too small?

:::challenge cache-health

## next: Keys that go because their time is over

Eviction deletes keys that you might still need. Expiry deletes keys whose time is over. The next lesson shows how you give a key such a time.

## refs
- src: evict.c evictionTimeLimitUs | From the tenacity to a time limit
- src: evict.c evictionTimeProc | Goes on with the deleting later
- src: evict.c getMaxmemoryState | Compares used_memory with the limit
- src: redis.conf maxmemory-eviction-tenacity | What the setting does
- doc: https://redis.io/docs/latest/develop/reference/eviction/ | Eviction
- doc: https://redis.io/docs/latest/commands/info/ | INFO, with the numbers in the stats part
