---
title: "HyperLogLog: count millions in 12 KB"
minutes: 13
summary: A HyperLogLog counts how many different things it has seen. It never needs more than about 12 KB, also for a billion things. In return, the number is only about right. It is usually less than 1% off.
objectives:
- Count different visitors with PFADD and PFCOUNT
- Explain why the same visitor is counted only once
- Say what you can't ask a HyperLogLog
concepts:
- HyperLogLog
- Register
- Hash function
- Union
- Bit
---
## problem: How many different people?

A page was opened 40 million times today. How many different people was that?

To count each person only once, you have to remember who was already there. A [[set]] of 20 million IDs needs hundreds of megabytes. And tomorrow you need another one.

But perhaps you don't need the exact number. Is "about 20 million" good enough?

## example: Three commands

```redis
PFADD visitors:mon ana bo chen
PFADD visitors:mon ana
PFCOUNT visitors:mon
```

1. `PFADD` shows three visitors to the counter. The answer is `1`, because something changed.
2. Ana comes again. The answer is `0`: nothing changed.
3. `PFCOUNT` says about how many different visitors there were: `3`.

Small numbers are almost always exact. With millions, the answer is usually less than 1% off.

The letters PF honour Philippe Flajolet, one of the people who invented this method.

## concept: Rare things need many tries

How can Redis count without a list? Think of throwing a coin.

- Somebody tells you: "I threw heads twice in a row." That happens quickly.
- Somebody else says: "I threw heads twenty times in a row." Then this person has thrown the coin very often.

So a rare result tells you that there were many tries.

Redis does this with a [[hash function]]. It turns each visitor into a row of bits that looks random. Then it counts the zeros up to the first 1. One in two rows begins with a 1. Only about one in a thousand begins with ten zeros. If Redis has seen ten zeros, it has probably seen about a thousand different visitors.

**Why is a visitor counted only once?** The same name always gives the same row of bits. So a second visit brings nothing new.

## concept: 16,384 small notes

One lucky row could spoil the result. So Redis doesn't use one record, but 16,384. Each one is called a [[register]].

A part of the bits says which register to use. The register remembers only the longest row of zeros it has seen. At the end, Redis calculates the answer from all registers together. The luck is balanced out.

How exact is it? Redis says 0.81%. This is a typical difference, not a limit. About two of three counters are closer than that. The others are further off.

## visual: Count a crowd

:::lab hll count

1. Press "Add 1,000 new users". Compare the real number with what Redis says.
2. Press "Add the last users again". What changes?
3. Press "Add 1,000 new users" once more. What happens to the form and the size?
4. Press "Add 10,000 new users" three times. Compare the size with that of a set.

:::reveal What you should see
1. Redis says 1,007. That is 0.7% too many.
2. Nothing. These users were already counted.
3. The form changes from small to full, and the size goes up to 12 KB. It stays there from now on.
4. The counter still has 12 KB. A set would need about 1 MB. The difference is still below 1%.
:::

## concept: Put several days together

`PFMERGE` combines counters. A user who came on both days is counted only once.

```redis
PFMERGE visitors:both visitors:mon visitors:tue
PFCOUNT visitors:both
```

The first key is the new one, and after it come the counters to combine. For each register, Redis takes the larger number. The result is the same as if all users had been added to one counter.

So you can keep one counter for each hour or for each server, and combine them later.

## visual: What happens to one name

:::lab hll registers

1. Press "Add (PFADD)" for `user:1`. Which register does Redis use, and what does it store?
2. Press the button again for `user:2`. Does it use the same register?

:::reveal What you should see
1. Register 2,131. The rest of the bits begins with three zeros and a 1, so Redis stores 4.
2. No, it uses register 13,703 and stores 2. The name `user:2` gives completely different bits.
:::

## performance: Quick, with one exception

On our test server:

| Command | Time |
|---|---|
| `PFADD` with one visitor | 3 µs |
| `PFCOUNT` of one key that hasn't changed | 0.5 µs |
| `PFCOUNT` of 30 keys at once | 214 µs |

For one key, Redis saves the last answer. For several keys it has to combine all registers again each time. If you often ask about the same 30 days, combine them once with `PFMERGE`.

## application: What you can't do

- **You can't ask who was there.** Redis doesn't store the names. That can also be good for privacy.
- **You can't remove somebody.** For "the last 24 hours", keep one counter for each hour and combine 24 of them.
- **Don't use it where every single one matters:** not for money, votes or tickets. Use a [set](/learn/sets-basics) there.

## internals: Two forms

This part is for people who like to read code. You don't need it for the questions.

- `hllPatLen()` calculates the hash. The lowest 14 bits say which register, because 2^14 is 16,384. It counts the zeros in the other 50.
- The full form ("dense") gives each register 6 bits. That is 12,288 bytes, plus a header of 16 bytes.
- A new counter is almost empty. So Redis writes it in a short form ("sparse"), like "14,000 empty registers". `hllSparseToDense()` changes to the full form when the short one would need more than 3,000 bytes. This limit is the setting `hll-sparse-max-bytes`.
- The value is a normal string that begins with `HYLL`.

## check: Check yourself

:::quiz
? A visitor comes back forty times on the same day. What does the counter do?
- [ ] It counts 40
- [x] Nothing after the first time
- [ ] It counts about 40, with a small mistake
> The same name gives the same bits, so the register already has this number.
? Redis says 1,000,000. What do you know?
- [ ] There were exactly 1,000,000 different visitors
- [x] There were about 1,000,000, probably within 1% or so
- [ ] There were at least 1,000,000
> The number is an estimate. It can be a little too high or too low.
? You combine Monday and Tuesday with PFMERGE. What about a user who came on both days?
- [x] The user counts once
- [ ] The user counts twice
- [ ] Redis asks you what to do
> Both days have the same number for this user in the same register. Redis takes the larger one, which is the same.
:::

## challenge: Visitors of two days

:::challenge hll-days

## next: What is near me?

A HyperLogLog turns names into bits to count them. The next type turns a place on the map into one number, and then finds what is near.

## refs
- src: hyperloglog.c hllPatLen | From a name to a register and a number
- src: hyperloglog.c hllSparseToDense | From the short form to the full one
- src: hyperloglog.c hllCount | Calculates the answer
- src: redis.conf hll-sparse-max-bytes | The limit of 3,000 bytes
- doc: https://redis.io/docs/latest/develop/data-types/probabilistic/hyperloglogs/ | HyperLogLog
- doc: https://redis.io/docs/latest/commands/pfcount/ | PFCOUNT
- doc: https://redis.io/docs/latest/commands/pfmerge/ | PFMERGE
