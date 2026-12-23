---
title: "Bloom and cuckoo filters: seen before?"
minutes: 13
summary: A filter answers the question "Have I seen this before?" with very little memory. Its no is always right. Its yes is sometimes wrong, and you choose how often. A Bloom filter only grows. From a cuckoo filter you can also delete.
versions: These filters are part of Redis since version 8.0. Before that, they were an extra module.
objectives:
- Say which answer of a Bloom filter is certain
- Calculate how much memory a filter needs
- Choose between a Bloom filter, a cuckoo filter and a set
concepts:
- Bloom filter
- Cuckoo filter
- False positive
- Fingerprint
- Hash function
---
## problem: Is this name still free?

A website has 50 million user names. Somebody types a new name, and the site should say at once whether it is free.

You could ask the database for every letter that is typed. That is a lot of work. You could keep all names in a [[set]]. That needs several GB of memory.

But most new names are free. A quick and certain "no, I don't know this name" would answer most questions. For the rest, you still ask the database.

## concept: A row of lamps

Imagine a long row of lamps. All are off. For each name you turn on seven of them. A [[hash function]] says which ones, and for the same name it always says the same seven.

Now somebody asks about a name. You look at its seven lamps:

- **One of them is off.** Then this name was never added. That is certain.
- **All are on.** Then the name was probably added. But perhaps other names turned on these seven lamps.

This is a [[Bloom filter]]. The lamps are bits. A wrong yes is called a [[false positive]].

## example: Ask the filter

```redis
BF.RESERVE names 0.01 1000000
BF.ADD names ana
BF.EXISTS names ana
BF.EXISTS names zoe
```

1. `BF.RESERVE` creates a filter. `0.01` means: at most 1 of 100 answers for unknown names may be a wrong yes. `1000000` is the number of names that you expect.
2. `BF.ADD` adds a name. The filter doesn't store the name itself.
3. The answer for `ana` is `1`: probably yes.
4. The answer for `zoe` is `0`: certainly no. With bad luck it could be `1`.

## visual: Fill a filter

:::lab sketch bloom

1. Press "Fill it". How many of the 2,000 questions get a wrong yes?
2. Press "Add 100 items". What does the filter do, now that it is full?
3. Choose "10%" and press "Fill it". Compare the number of bits.

:::reveal What you should see
1. 0.85%. That is below the 1% that you asked for.
2. It adds a second, larger layer. A question now has to look at both. With "Take no more (NONSCALING)", it refuses new items.
3. 640 bits and not 1,152. If you accept more mistakes, you need less memory.
:::

## concept: How large must it be?

The memory depends on two things only: how many items you expect, and how many wrong answers you accept. The length of the names doesn't matter.

| Wrong yes answers | Bits for each item |
|---|---|
| 10% | 4.8 |
| 1% | 9.6 |
| 0.1% | 14.4 |

**An example.** You expect 1 million names and accept 1%:

```text
1,000,000 × 9.6 bits = 9,600,000 bits
9,600,000 ÷ 8 = 1,200,000 bytes = 1.2 MB
```

This is for a filter that doesn't grow. A filter that can grow needs about 15% more, because its first layer is a little more careful.

## concept: A filter from which you can delete

You can't delete from a Bloom filter. If you turned off seven lamps, you could turn off a lamp that another name needs.

A [[cuckoo filter]] can do it. It stores a short [[fingerprint]] of each item, one byte long, in a table with buckets. For each item there are two possible buckets. If both are full, Redis moves an old fingerprint to its other bucket. The bird of this name does something similar with the eggs in a nest.

`CF.ADD` adds an item, `CF.EXISTS` asks, and `CF.DEL` deletes.

:::lab sketch cuckoo

1. Press "Add 50 items", and then "Ask (CF.EXISTS)" for `user:3`. In which buckets can it be?
2. Press "Delete (CF.DEL)". What is the answer now?
3. Press "Add 50 items" twice more. What happens?

:::reveal What you should see
1. In bucket 24 or in bucket 41. The answer is 1 (maybe).
2. 0 (no). Its fingerprint is gone.
3. The filter gets too full. Redis moved up to 20 items and found no room. So it added a second filter.
:::

:::note trap
Delete only items that you really added. Another item can have the same fingerprint. Then `CF.DEL` deletes the fingerprint of the other item, and the filter says no for something that is there.
:::

## application: Good uses, and bad ones

**Good uses:**

- Is this user name taken? For a no, you don't have to ask the database.
- Has this person already seen this advertisement?
- Is this web address on a list of dangerous sites?

**Don't use a filter** if a wrong yes does harm, for example if it blocks a payment. And a filter can't give you a list of what is in it. In both cases, use a [set](/learn/sets-basics).

## performance: Quick at any size

A question looks at a few bits, always the same number. So it is as quick with a hundred million items as with a hundred.

Choose the size well at the beginning. If a filter has to add many layers, each question has to look at all of them.

## internals: Where the code is

This part is for people who like to read code. You don't need it for the questions.

- The filters come from the module RedisBloom, which is delivered with Redis 8. Its source code is in a repository of its own. Redis gives a module its own types with `RM_CreateDataType()`.
- A Bloom filter doesn't calculate seven different hash functions. It calculates two numbers, `a` and `b`, and uses `a`, `a + b`, `a + 2b` and so on.
- In a cuckoo filter, the second bucket is calculated from the first one and the fingerprint. So Redis can move a fingerprint without knowing the item.

## check: Check yourself

:::quiz
? A Bloom filter says no for a name. How sure can you be?
- [x] Completely sure
- [ ] 99% sure
- [ ] Not sure at all
> At least one of the bits is 0. If the name had been added, all of them would be 1.
? You accept fewer wrong answers: 0.1% and not 1%. What does it cost?
- [ ] Ten times as much memory
- [x] About one and a half times as much memory
- [ ] Nothing
> 14.4 bits and not 9.6 bits for each item.
? You need to delete items again. Which filter do you take?
- [ ] A Bloom filter
- [x] A cuckoo filter
- [ ] Both can do it
> In a Bloom filter, several items share the same bits. So you can't delete one of them.
:::

## challenge: How large is the filter?

:::challenge bloom-size

## next: Not only if, but how often

A filter says whether something was there. The next lesson counts how often, also with a fixed small memory, and finds the most frequent items.

## refs
- src: module.c RM_CreateDataType | How a module adds a type
- doc: https://redis.io/docs/latest/develop/data-types/probabilistic/bloom-filter/ | Bloom filter
- doc: https://redis.io/docs/latest/develop/data-types/probabilistic/cuckoo-filter/ | Cuckoo filter
- doc: https://redis.io/docs/latest/commands/bf.reserve/ | BF.RESERVE
- doc: https://redis.io/docs/latest/commands/cf.del/ | CF.DEL, with a warning
