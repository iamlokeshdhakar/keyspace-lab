---
title: "Bitmaps: one bit for each user"
minutes: 12
summary: A bitmap stores a yes or a no for each user in a single bit. So ten million users need only 1.25 MB. Redis can count the yes answers and combine several days. The users need small numbers, because the memory depends on the largest one.
versions: BITOP knows DIFF, DIFF1, ANDOR and ONE since Redis 8.2. Redis 8.12 can also store bitmaps in a compressed form, which is switched off at first.
objectives:
- Mark users with SETBIT and count them with BITCOUNT
- Find out who came on several days
- Calculate how much memory a large user number needs
concepts:
- Bitmap
- Bit
- Byte
- String
- Main thread
---
## problem: Who was here today?

Your app has ten million users. For each day you want to know who opened it.

A [[set]] with ten million user numbers needs about 300 MB. You need one for each day, so a month needs about 9 GB. But all you want to know about each user is a yes or a no.

## concept: A long row of switches

Think of a long wall with light switches. Each user has a switch with a number. If the user comes, you turn it on.

A [[bitmap]] is this wall. Each switch is one [[bit]]: 1 means yes, and 0 means no. Eight bits fit into one [[byte]].

```text
user    0 1 2 3 4 5 6 7   8 9 ...
bit     0 0 0 0 0 0 0 1   0 0 ...
        first byte        second byte
```

Redis stores the row as a normal string. So `TYPE` answers `string`, and most of what you know about strings is true here too.

## example: Mark, ask and count

```redis
SETBIT seen:mon 7 1
SETBIT seen:mon 1000 1
GETBIT seen:mon 7
BITCOUNT seen:mon
```

1. `SETBIT seen:mon 7 1` turns on the bit of user 7. The answer is `0`: this was the old value.
2. The second command does the same for user 1000.
3. `GETBIT` reads the bit of user 7. The answer is `1`.
4. `BITCOUNT` counts all bits that are 1. The answer is `2`.

If you ask for a user far behind the end, Redis answers `0`. That is not an error.

## concept: Combine several days

`BITOP` compares whole bitmaps, bit by bit. It saves the result under a new key.

```redis
BITOP AND both seen:mon seen:tue
```

After `BITOP` comes the kind of comparison, then the new key, then the bitmaps to compare. Here `both` has the users who came on Monday **and** on Tuesday.

| Word | Who is in the result? |
|---|---|
| `AND` | Users who are in all bitmaps |
| `OR` | Users who are in at least one |
| `NOT` | Users who are not in it. It takes only one bitmap |
| `DIFF` | Users who are in the first one, and in none of the others |
| `ONE` | Users who are in exactly one |

There are three more: `XOR`, `DIFF1` and `ANDOR`. The lab shows them all.

The result is a copy. If you change `seen:mon` later, `both` stays as it is.

## visual: Three days, one bit for each user

:::lab bitmap bits

1. Press "Combine the days". Which user came on all three days?
2. Press "DIFF" and then "Combine the days" again. Who came only on Monday?
3. Press "User 1,000". How long is the value now?
4. Press "User 1,000,000". Compare the memory with a set.

:::reveal What you should see
1. User 5.
2. User 1.
3. 126 bytes. User 1,000 is in byte number 126, and Redis has to store all bytes before it.
4. The value has 122 KB now, and only seven users are in it. A set needs 64 bytes for them.
:::

## performance: The largest number decides

The memory doesn't depend on how many users came. It depends on the **largest** user number. You can calculate it: divide the number by 8, take the whole number, and add 1.

**An example.** User 2,000,000 comes:

```text
2,000,000 ÷ 8 = 250,000      so the value has 250,001 bytes
```

This has a dangerous side. The largest number that Redis allows is 4,294,967,295. A single `SETBIT` with it creates a value of 512 MB.

`BITCOUNT` and `BITOP` read all bytes. On our test server, `BITCOUNT` needed 0.3 ms for ten million users. That is fine. With a hundred times as much, other clients have to wait.

## application: When it fits, and when it doesn't

**Good uses:** who was here today, who has seen a message, who has turned on a new feature, which seats are taken.

**Not a good fit:**

- The user numbers are very large or random. Then use a set.
- Only a few of many users say yes. A set is smaller then.
- You only want to know how many, not who. Then [HyperLogLog](/learn/hyperloglog) is easier.

:::note version
Redis 8.12 has a second form for bitmaps. It is called Roaring, and it needs no memory for long empty parts. It is off at first, and you turn it on with `bitmap-default-roaring yes`. Such a key has the type `bitmap`, and `GET` doesn't work with it. There is no command that changes it back.
:::

## internals: From a number to a bit

This part is for people who like to read code. You don't need it for the questions.

- `setbitCommand()` finds the byte with `offset >> 3`, which means "divided by 8". The rest says which bit in this byte.
- `lookupStringForBitCommand()` makes the string longer if it is too short. It fills the new part with zeros.
- `bitopCommandGeneric()` does the work of `BITOP`.

## check: Check yourself

:::quiz
? A new key gets `SETBIT flags 8000000 1`. About how much memory does it need?
- [ ] One byte, because only one bit is 1
- [x] About 1 MB
- [ ] About 8 MB
> 8,000,000 ÷ 8 is 1,000,000. Redis has to store all bytes up to this bit, and nearly all of them are zero.
? You made `both` with BITOP AND from Monday and Tuesday. Then user 9 is added to both days. Is user 9 in `both`?
- [ ] Yes, because Redis updates the result
- [x] No, because the result is a copy
- [ ] Only after the next BITCOUNT
> Run BITOP again to get a new result.
? You want to know how many users came today. You don't need to know who, and their IDs are random texts. Is a bitmap a good choice?
- [ ] Yes, it always needs the least memory
- [x] No, because each user needs a small number
- [ ] No, because Redis can't count bits
> SETBIT needs a whole number for each user. HyperLogLog takes any text.
:::

## challenge: Loyal and lost users

:::challenge bitmap-days

## next: More than a yes or a no

A bitmap keeps one bit for each user. The next lesson keeps small numbers in the same kind of value.

## refs
- src: bitops.c setbitCommand | SETBIT
- src: bitops.c lookupStringForBitCommand | Makes the string longer
- src: bitops.c bitopCommandGeneric | BITOP
- src: redis.conf bitmap-default-roaring | The compressed form, and why it is off
- doc: https://redis.io/docs/latest/develop/data-types/strings/bitmaps/ | Bitmaps
- doc: https://redis.io/docs/latest/commands/setbit/ | SETBIT
- doc: https://redis.io/docs/latest/commands/bitop/ | BITOP, with pictures
