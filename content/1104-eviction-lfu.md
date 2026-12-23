---
title: "LRU or LFU: last used, or often used?"
minutes: 14
summary: The rule lru looks at the last use of a key. The rule lfu counts how often a key is used, with one small counter for each key. lfu keeps your popular keys when a program reads everything once. lru is better when the popular keys change quickly.
versions: The rules and the counter are the same in Redis 7 and 8.
objectives:
- Explain how one byte can count millions of reads
- Calculate how likely it is that a read raises the counter
- Choose between LRU and LFU
concepts:
- LRU
- LFU
- Hit rate
- Eviction policy
- Sample
---
## problem: The slow morning

A shop has a cache with the rule `allkeys-lru`. It works well, but every morning the shop is slow for some minutes.

At four o'clock in the morning, a program makes a report. It reads every item of the shop once. For `lru`, all these items were used a moment ago. So Redis keeps them, and deletes the popular items, which nobody has read since the evening.

Can Redis see the difference between "read once" and "read all the time"?

## concept: How LFU counts with one byte

The rule `lfu` deletes keys that are used rarely. So Redis needs a counter for each key. It has only one byte for it, and the largest number in one byte is 255. But a popular key is read millions of times.

The solution: Redis doesn't count every read. **The higher the counter is, the smaller the chance that a read raises it.** It is like a game in which each level is harder than the last one.

A new key starts with 5. (If it started with 0, Redis would delete new keys at once.) When somebody reads a key, Redis calculates the chance like this:

1. Take 5 away from the counter.
2. Multiply by the factor. The setting is `lfu-log-factor`, and it is normally 10.
3. Add 1.
4. The chance is 1 divided by this result.

**An example with numbers.** The counter is 25, and the factor is 10.

```text
25 - 5       = 20
20 × 10      = 200
200 + 1      = 201
1 ÷ 201      = 0.005, so about 0.5%
```

About 1 of 200 reads raises this counter from 25 to 26. Some more examples with the factor 10:

| Counter now | Chance that a read raises it |
|---|---|
| 5 | 1 ÷ 1 = 100% |
| 6 | 1 ÷ 11 = about 9% |
| 10 | 1 ÷ 51 = about 2% |
| 25 | 1 ÷ 201 = about 0.5% |

The configuration file of Redis shows how high the counter gets with the factor 10:

| Reads of the key | Counter |
|---|---|
| 100 | 10 |
| 1,000 | 18 |
| 100,000 | 142 |
| 1,000,000 | 255 |

**The counter also goes down.** It loses one point every minute. So only a key that is still read often can keep a high counter, and a key that was popular yesterday doesn't stay forever. Even the highest counter, 255, reaches 0 after 255 minutes. That is a little more than 4 hours. The setting `lfu-decay-time` says how many minutes one point takes. It is normally 1.

## visual: Three rules, the same visitors

:::lab eviction compare

1. "The same items stay popular" is chosen. Which rule has the lowest hit rate, and which one the highest?
2. Choose "A program reads everything once". Compare the last part, "In the morning".
3. Choose "Other items become popular". Which rule has a problem now, and why?

:::reveal What you should see
1. Random is the lowest, with about 70 to 75%. LFU is the highest, with 87 to 89%.
2. In the morning LFU has 84%, and LRU only 71%. The program raised each counter only a little, so LFU kept the popular items. LRU has to load them again.
3. LFU falls to about 40%. The old items still have high counters, although nobody wants them. Each new item starts with a low counter and is soon deleted again. LRU is back at 82%.
:::

## application: LRU or LFU?

| Your data | The better rule |
|---|---|
| The same keys are popular for days | `lfu` |
| A program sometimes reads every key once | `lfu` |
| New keys become popular quickly, for example news | `lru` |
| You don't know | Start with `lru`, and compare the hit rates |

In the lab, everything happens within a minute. On a real server the counters go down with time, so `lfu` also learns what is new. That takes some minutes, up to a few hours.

You can look at the values that Redis stores:

- `OBJECT IDLETIME key` shows for how many seconds nobody has used a key. With an `lrm` rule it shows the time since the last write. It doesn't work with an `lfu` rule.
- `OBJECT FREQ key` shows the counter. It works only with an `lfu` rule.
- `redis-cli --hotkeys` lists the keys with the highest counters. It also needs an `lfu` rule.

## internals: 24 bits, used in another way

This part is for people who like to read code. You don't need it for the questions.

Every key has 24 bits (3 bytes) for its last use. With `lfu` they are split: 16 bits hold the minute of the last change, and 8 bits hold the counter. This function raises the counter:

```c
uint8_t LFULogIncr(uint8_t counter) {
    if (counter == 255) return 255;
    double r = (double)rand()/RAND_MAX;
    double baseval = counter - LFU_INIT_VAL;       /* 5 */
    if (baseval < 0) baseval = 0;
    double p = 1.0/(baseval*server.lfu_log_factor+1);
    if (r < p) counter++;
    return counter;
}
```

## check: Check yourself

:::quiz
? The counter of a key is 5. How likely is it that the next read raises it?
- [x] 100%
- [ ] 50%
- [ ] About 9%
> 5 - 5 = 0, then 0 × 10 + 1 = 1, and 1 ÷ 1 = 100%. The first step is always free.
? The rule is allkeys-lfu. A key was read a million times last month, and never since. What happens to it?
- [ ] It stays forever, because its counter is so high
- [x] Its counter went down to 0 within a few hours, so Redis can delete it
- [ ] Redis deleted it one minute after the last read
> The counter loses one point every minute, and no reads raise it again. From 255 to 0 that takes 255 minutes.
? A program reads all keys once, every night. Which rule keeps the popular keys?
- [ ] allkeys-lru
- [x] allkeys-lfu
- [ ] allkeys-random
> One read raises a counter by one point at most. The popular keys have higher counters, so they stay.
:::

## challenge: How likely is one more point?

:::challenge lfu-freq

## next: Is my cache big enough?

You can choose a rule now. The next lesson is about a server that is full every day: how to see whether it does well, and what to change if not.

## refs
- src: evict.c LFULogIncr | Raises the counter, or not
- src: evict.c LFUDecrAndReturn | Lowers the counter with time
- src: server.h LFU_INIT_VAL | The first value of the counter: 5
- src: redis.conf lfu-log-factor | The settings, with the table of counters
- doc: https://redis.io/docs/latest/develop/reference/eviction/ | Eviction, with the details of LRU and LFU
- doc: https://redis.io/docs/latest/commands/object-freq/ | OBJECT FREQ
