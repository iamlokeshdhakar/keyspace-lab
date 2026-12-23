---
title: "Count-min sketch and top-k: how often?"
minutes: 10
summary: A count-min sketch counts how often each thing was seen, in a table of fixed size. Its answer can be too high, but never too low. Top-k keeps a short list of the most frequent things. Both need the same memory for a thousand things and for a billion.
versions: Both types are part of Redis since version 8.0. Before that, they were in an extra module.
objectives:
- Explain why a count-min sketch is never too low
- Say what makes its answers more exact
- Choose the right small structure for a question
concepts:
- Count-min sketch
- Top-k
- Hash function
- Sorted set
---
## problem: Which songs are played most?

A music service has 100 million songs. Each time a song is played, you want to count it. In the evening you want to know the ten most popular ones.

A [sorted set](/learn/zset-basics) can do that with `ZINCRBY`. But it needs a member for every song that was played at least once. That can be several GB, although you only care about the top.

## concept: A small table for many counters

A [[count-min sketch]] is a table with a few rows of counters. For each song, a [[hash function]] chooses one counter in each row.

- **A song is played:** Redis adds 1 to its counter in each row.
- **You ask for a song:** Redis looks at its counters and takes the **smallest** number.

**An example** with four rows. The song `sun` was played 10 times:

```text
row 1:  12     another song shares this counter
row 2:  10     nobody shares it
row 3:  17
row 4:  10
answer: 10     the smallest one
```

Why the smallest? Other songs can share a counter and make it larger. Nothing makes it smaller. So the smallest number is closest to the truth. The answer can be too high, but **never too low**.

## example: Count with it

```redis
CMS.INITBYPROB plays 0.001 0.002
CMS.INCRBY plays sun 1 moon 1
CMS.QUERY plays sun
```

1. `CMS.INITBYPROB` creates the table. `0.001` means: an answer may be too high by 0.1% of all plays together. `0.002` says how rarely it may be worse than that.
2. `CMS.INCRBY` counts one play for `sun` and one for `moon`.
3. `CMS.QUERY` asks for a song.

After a million plays, 0.1% is 1,000. For a song with 200,000 plays, this mistake is small. For a song with 3 plays, the answer is useless.

## visual: Make the table larger and smaller

The lab counts 1,000 events. A few items are very frequent.

:::lab sketch cms

1. Look at the table. How far off are the answers?
2. Move "Counters in one row (width)" to 20. What happens to the rare items in the last lines?
3. Move it to 400. What does that cost?

:::reveal What you should see
1. They are right, or 1 to 3 too high.
2. Items that were seen once get answers of about 17 to 24. Too many items share each counter. The most frequent item is still almost right: 200 and not 184.
3. All answers in the table are exact now, but the counters need 6,400 bytes and not 1,600.
:::

## concept: Only the best ones: top-k

Often you need only the top list. [[Top-k]] keeps it for you. The k is the number of places, for example 10.

It works with a small table too. If two items want the same place, the frequent one stays and the rare one is pushed out. So the numbers can be a little too low.

```redis
TOPK.RESERVE hits 10
TOPK.ADD hits sun moon sun
TOPK.LIST hits WITHCOUNT
```

`TOPK.LIST` gives you the list. With `WITHCOUNT` it also says about how often each item was seen.

:::lab sketch topk

1. Compare the two lists. Are the right items in it? Are the numbers right?
2. Move "Places in one row (width)" to 4. What gets worse?

:::reveal What you should see
1. All five are right. Items 3 and 5 have changed places, because their numbers are too low.
2. The five items are still the right ones here. But their numbers are far too low: item 2 has 22 and not 89.
:::

## application: Which small structure for which question?

| Question | Structure | How it can be wrong |
|---|---|---|
| Have I seen this before? | [Bloom or cuckoo filter](/learn/probabilistic) | A wrong yes |
| How many different ones? | [HyperLogLog](/learn/hyperloglog) | A little too high or too low |
| How often was this one seen? | Count-min sketch | Too high |
| Which ones are seen most? | Top-k | A missing item, or a number that is too low |

There is one more: a **t-digest** answers questions such as "How long do the slowest 1% of all requests take?".

If you have only a few thousand items, use a [sorted set](/learn/zset-basics) or a [hash](/learn/hashes-basics). They are exact, and still small.

## performance: The size never changes

You choose the size when you create the key. Every count and every question then needs the same few steps. The table never grows, so a very busy day needs no more memory than a quiet one.

There is no way back, too: you can't make the table larger later. You have to create a new one and count again.

## internals: Why the names

This part is for people who like to read code. You don't need it for the questions.

- `CMS.INITBYPROB` calculates the width as 2 divided by the mistake that you accept. For 0.001 that is 2,000 counters in a row. Each one has 4 bytes.
- Top-k uses a method called HeavyKeeper. If an item finds another one in its place, it makes the number there smaller by chance. The larger the number, the less often this happens.
- Both come from the module RedisBloom, which is delivered with Redis 8.

## check: Check yourself

:::quiz
? A count-min sketch answers 130 for a song. What do you know?
- [x] The song was played at most 130 times
- [ ] The song was played at least 130 times
- [ ] The song was played exactly 130 times
> Other songs can make a counter larger, but nothing makes it smaller.
? Why does it take the smallest of its counters?
- [ ] Because it is the first one
- [x] Because the smallest one was changed least by other items
- [ ] To save time
> Every counter holds at least the real number. The smallest is the closest.
? You have 500 products and want to know exactly how often each one was sold. What do you use?
- [ ] A count-min sketch
- [ ] Top-k
- [x] A sorted set or a hash
> 500 members need very little memory, and the numbers are exact.
:::

## challenge: Which one do you take?

:::challenge pick-a-sketch

## next: Exact again

The last lessons traded a little truth for a lot of memory. The next type is exact again: it finds a value by its position, also at position 1,000,000.

## refs
- src: module.c RM_CreateDataType | How a module adds a type
- doc: https://redis.io/docs/latest/develop/data-types/probabilistic/count-min-sketch/ | Count-min sketch
- doc: https://redis.io/docs/latest/develop/data-types/probabilistic/top-k/ | Top-k
- doc: https://redis.io/docs/latest/develop/data-types/probabilistic/t-digest/ | t-digest
- doc: https://redis.io/docs/latest/commands/cms.query/ | CMS.QUERY
