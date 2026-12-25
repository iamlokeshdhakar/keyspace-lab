---
title: Expiry and eviction
minutes: 12
summary: Redis deletes keys by itself for two reasons. Their time is over, or the memory is full. In both cases it doesn't look at all keys. It takes a few, decides, and looks at the clock. You read both pieces of code.
versions: The check for keys that are protected with BLESS is new in 8.12.
objectives:
- Say which three paths delete a key without a client
- Calculate how much work one round does
- Follow Redis when it chooses a key to delete
concepts:
- Active expiration
- Lazy expiration
- Eviction
- Candidate pool
- maxmemory
---
## problem: Who has deleted my key?

A key is gone. No program has deleted it. So who was it?

There are only two possible reasons. The time of the key was over, or the memory was full. Both are short pieces of code, in `expire.c` and `evict.c`. And both have the same problem: there may be 100 million keys, and all clients are waiting.

## concept: Taste, don't count

A cook wants to know if the soup needs salt. The cook doesn't drink the whole pot. One spoon is enough.

Redis does the same. It takes a few keys, looks at them, and decides if it is worth going on. After some rounds it also looks at the clock, and stops when its time is up.

| Path | When | Function |
|---|---|---|
| [[Lazy expiration]] | A client asks for a key whose time is over | `expireIfNeeded()` |
| [[Active expiration]] | Some times in every second, also without clients | `activeExpireCycle()` |
| [[Eviction]] | The memory is full, and a command comes | `performEvictions()` |

Each time, Redis also passes a `DEL` or `UNLINK` on to its replicas and to the log.

## visual: Keys whose time is over

:::lab source active-expire

1. Go through the steps. How many keys does one round look at?
2. After the first round, why does Redis do another one at once?
3. At the end, some old keys are still in the memory. Is this an error?

:::reveal What you should see
1. 20, however many there are.
2. 6 of 20 keys were too old. This is 30%, and only 10% are allowed. So there are probably many more.
3. No. Redis accepts a few of them. Nobody can read them, because every `GET` checks the time first.
:::

## example: Work harder

The setting `active-expire-effort` goes from 1 to 10. The normal value is 1. Each step more changes four numbers:

| | With 1 | Each step more |
|---|---|---|
| Keys in one round | 20 | 5 more |
| Old keys that are accepted | 10% | 1% less |
| Time for the short run before the sleep | 1,000 µs | 250 µs more |
| Share of the time for the long run | 25% | 2% more |

So with 3, a round looks at 20 + 2 × 5 = 30 keys, and accepts 8%.

## visual: The memory is full

:::lab source perform-evictions

1. Go through the steps. Why can the list hold a key that doesn't exist any more?
2. Which key must go in the end?
3. What would happen if `page:4` were protected with `BLESS`?

:::reveal What you should see
1. The list, the [[candidate pool]], stays there between two calls. In the meantime, a client can delete a key.
2. `page:4`, the second best.
3. Redis would skip it and take the next one from the list.
:::

## application: What this means for you

- **Don't use the end of a key as an alarm clock.** Redis may delete the key later than its time. If something must happen at 12:00, keep the times in a sorted set, and look at it yourself.
- **`expired_stale_perc`** in `INFO stats` tells you about how many keys with an end are already too old. If it stays above 10 and memory is short, set `active-expire-effort` a little higher.
- **A replica doesn't delete by itself.** It hides an old key and waits for the `DEL` of its primary. So both always have the same data.

## performance: Not longer than a moment

Eviction also looks at the clock. With the normal settings, it works for 500 µs at most. If the memory is still too full then, Redis runs the command of the client all the same, and a timer goes on with the eviction.

So the memory can be above [[maxmemory]] for a moment. An `OOM` error comes only when Redis finds no key at all that it may delete.

## internals: More in the code

This part is for people who like to read code. You don't need it for the questions.

- `evictionPoolPopulate()` takes some keys by chance, 5 with the normal settings. Good ones go into the pool of 16.
- `getMaxmemoryState()` calculates how full the memory is. The buffers for the replicas don't count. Otherwise every deleted key would fill them with a `DEL`, and Redis would have to delete even more.
- The clock is read every 16 rounds in `activeExpireCycle()`, and every 16 deleted keys in `performEvictions()`. Reading it more often would cost more than it saves.
- `isSafeToPerformEvictions()` says "no" while data is loading, and usually also on a replica.

## check: Check yourself

:::quiz
? A round finds 3 old keys among 20. What does Redis do, with the normal settings?
- [x] Another round, because 15% is more than 10%
- [ ] It stops, because 3 is a small number
- [ ] It looks at all keys
> 3 of 20 is 15%.
? The memory is full. Redis has worked on it for 500 µs, but it is still not enough. What happens to the SET of the client?
- [ ] It gets an OOM error
- [x] It runs, and Redis deletes more keys a moment later
- [ ] It waits until there is enough memory
> The time of the client is more important. A timer goes on with the work.
? The time of a key was over two seconds ago, but it is still in the memory. What does GET say?
- [ ] The old value
- [x] nil
- [ ] An error
> Every access checks the time first. This is lazy expiration.
:::

## challenge: More effort

:::challenge expire-effort

## next: Onto the disk

The keys that stay should also be there after a restart. The next lesson follows them to the disk.

## refs
- src: expire.c activeExpireCycle | The long run and the short run
- src: db.c expireIfNeeded | The check at every access
- src: evict.c performEvictions | Choose and delete
- src: evict.c evictionPoolPopulate | How a key gets into the pool
- src: evict.c getMaxmemoryState | What counts as used memory
- doc: https://redis.io/docs/latest/develop/reference/eviction/ | Eviction
- doc: https://redis.io/docs/latest/commands/expire/ | How keys expire
