---
title: How Redis picks which keys to remove
minutes: 11
summary: When the memory is full, Redis doesn't search all keys for the best one to delete. It looks at a few random keys, five by default, and remembers good candidates for the next time. That needs very little memory and time, and the result is almost as good.
versions: Since Redis 8.12, keys that are protected with BLESS don't count as checked keys. The rest is the same in Redis 7 and 8.
objectives:
- Explain how a few random keys can be enough
- Say why Redis remembers good candidates
- Decide whether to change the number of keys that it checks
concepts:
- Eviction
- Sample
- Candidate pool
- LRU
- Hit rate
---
## problem: Perfect order is expensive

The rule `lru` deletes the key that nobody has used for the longest time. How can Redis know which one that is?

The simple way is a list of all keys, with the last used one at the front. On every read, the key moves to the front. Then the last key in the list is always the right one to delete.

But such a list needs two addresses for each key, so 16 bytes. For 100 million keys that is 1.6 GB. And every single `GET` would also have to change the list. That is a high price for a question that Redis asks only when the memory is full.

## concept: Check a few, remember the best

Redis does something simpler. It works like tasting soup: one spoon tells you enough, so you don't have to eat the whole pot.

1. For each key, Redis notes only when it was last used. This needs 3 bytes, and they are already in the [[object header]].
2. When a key has to go, Redis picks a few keys at random, 5 by default. This is called a [[sample]].
3. It compares them and deletes the one that was unused for the longest time.
4. It remembers the others in a short list of at most 16 keys, the [[candidate pool]]. Next time, the new keys have to compete with the best old ones.

## example: Why it helps to remember

The numbers say for how many minutes each key was not used.

| Round | New keys that Redis checks | All candidates | Redis deletes |
|---|---|---|---|
| 1 | 3, **50**, 10, 20, 1 | 50, 20, 10, 3, 1 | the key with 50 |
| 2 | 5, 8, 2, 4, 6 | **20**, 10, 8, 6, 5, 4, 3, 2, 1 | the key with 20 |

In round 2, all five new keys were used only a few minutes ago. Without the candidate pool, Redis would delete the one with 8 minutes. With it, Redis takes the one with 20 minutes, which it remembers from round 1.

## visual: Is checking a few keys good enough?

The cache in this lab has room for 200 of 600 products. The same visitors come three times. Redis checks 1, 5 or 10 keys each time before it deletes one.

:::lab eviction sampling

1. Compare "average choice" in the three lines. 1 would be the perfect choice, and 200 the worst.
2. Now compare the hit rates. How much better is 10 than 5?
3. Press "Use other page views" a few times. Does the result stay the same?

:::reveal What you should see
1. With 1 key, the average choice is number 95 of 200. That is what you get by chance. With 5 keys it is number 23, and with 10 keys number 15.
2. The hit rate is about 71% with 1 key, and 73% with both 5 and 10. A perfect LRU has 74%. So 10 keys give better choices, but the visitors notice almost nothing of it.
3. The numbers change a little, but the order stays the same: 5 is much better than 1, and 10 is only a little better than 5.
:::

## performance: Should you check more keys?

The setting is `maxmemory-samples`. The configuration file of Redis describes it like this: 5 is good enough, 10 comes very close to a perfect LRU but needs more processor time, and 3 is faster but not very exact. The maximum is 64.

The lab shows the same: 10 keys give better choices than 5. But the hit rate, which is what your users notice, was almost equal. So keep the 5. Change it only if you measure that your hit rate gets better.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `evictionPoolPopulate()` in `evict.c` picks the random keys and puts them into the candidate pool, in order. The pool has 16 places (`EVPOOL_SIZE`).
- `performEvictions()` takes the best key from the pool. If this key was deleted in the meantime, it takes the next one.
- Every key has 24 bits (3 bytes) for its last use. With `lru` and `lrm` they hold a time in seconds. After about 194 days the number begins again at 0. So a key that nobody has used for longer than that can look new. In practice this rarely matters.
- The rules with `random` don't need the pool. The rule `volatile-ttl` uses it too, and compares the time that is left.

## check: Check yourself

:::quiz
? Why does Redis remember candidates from earlier rounds?
- [ ] To delete 16 keys at once
- [x] So that a good candidate from an earlier round isn't forgotten
- [ ] To protect keys with a TTL
> Five random keys can all be in heavy use. Then an older candidate is the better choice.
? What does Redis store for each key, so that `lru` works?
- [ ] Its place in a list of all keys
- [x] When it was last used, in 3 bytes
- [ ] How often it was read this week
> The 3 bytes are in the header of every key anyway. A list would need 16 bytes more, and work on every read.
? In the lab, 10 checked keys gave almost the same hit rate as 5. What does that tell you?
- [x] Five keys are usually enough
- [ ] The number of keys never matters
- [ ] Redis always finds the perfect key
> With only 1 key the hit rate was lower, so the number does matter. But from 5 to 10 it hardly changed.
:::

## challenge: Which key goes in round 3?

:::challenge pool-round

## next: Count, instead of looking at the clock

`lru` asks when a key was last used. Another question is how often it is used. The next lesson shows how Redis counts millions of reads with a single byte, and which of the two rules is better for you.

## refs
- src: evict.c evictionPoolPopulate | Checks a few keys and fills the candidate pool
- src: evict.c EVPOOL_SIZE | The size of the pool: 16
- src: evict.c estimateObjectIdleTime | For how long nobody has used a key
- src: db.c lookupKey | Notes the time on each use
- doc: https://redis.io/docs/latest/develop/reference/eviction/ | Eviction, with the details of LRU
