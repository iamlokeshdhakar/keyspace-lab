---
title: "Giving a key an end: EXPIRE and TTL"
minutes: 11
summary: You can tell Redis when a key should disappear. You give it a number of seconds, or an exact moment. Redis always stores the moment, so a restart doesn't make the time longer. Some commands keep this time when you change the value, and SET removes it.
versions: The words NX, XX, GT and LT after EXPIRE, and the command EXPIRETIME, came with Redis 7.0. The rest is the same in every version.
objectives:
- Give a key an end time in four ways
- Read the answers of TTL
- Know which commands keep the time and which remove it
concepts:
- TTL
- Expire
- Timestamp
- Key
---
## problem: An offer that ends at midnight

A shop has three keys that should not live forever:

- a login that ends after 30 minutes without a click
- a special offer that ends tonight at midnight
- a code that is good for only 90 seconds

Someone could delete these keys by hand at the right time. But Redis can do this for you, if you say when.

## concept: Four commands, one idea

| Command | You say | Example |
|---|---|---|
| `EXPIRE` | In how many seconds | `EXPIRE login:7 1800` |
| `PEXPIRE` | In how many milliseconds | `PEXPIRE code:7 90000` |
| `EXPIREAT` | At which moment, in seconds | `EXPIREAT offer 1893456000` |
| `PEXPIREAT` | At which moment, in milliseconds | `PEXPIREAT offer 1893456000000` |

The long number is a [[timestamp]]: the seconds since 1 January 1970. 1893456000 is the first moment of the year 2030, in the time of London.

All four do the same thing inside Redis. **It always stores the moment, in milliseconds.** Think of milk in a shop. The carton doesn't say "good for 7 days". It says "good until 12 May". So it doesn't matter when you look.

When you save a text, you can set the time in the same step: `SET code:7 9133 EX 90`.

## example: Ask how much time is left

`TTL` answers in seconds, and `PTTL` in milliseconds. `PERSIST` takes the time away, so that the key stays:

```redis
SET offer lamp EX 60
TTL offer
PERSIST offer
TTL offer
```

The first `TTL` answers `(integer) 60`, and the second one `(integer) -1`. Two answers have a special meaning:

| Answer | Meaning |
|---|---|
| `-1` | The key exists, but it has no end |
| `-2` | There is no such key. Perhaps its time is over |

`EXPIRETIME offer` answers with the moment itself, as a timestamp.

## concept: Which commands keep the time?

This is where most mistakes happen.

| What you do | The end time |
|---|---|
| Change a part of the value: `INCR`, `APPEND`, `HSET`, `LPUSH`, `SADD` | stays |
| Give the key a new name: `RENAME` | moves with the key |
| Save a new value with `SET` | **is removed** |
| Save a new value with `SET ... KEEPTTL` | stays |
| Delete the key and make it again | is removed |

An example: a login has a [[TTL]] of 1,800 seconds. A program changes it with `SET login:7 "new data"`. From now on, the key has no end. Thousands of such keys fill the memory, and nobody knows why.

## visual: Try it, and let time pass

:::lab terminal ttl

1. Type `SET offer lamp EX 60`, then `TTL offer`. Press "Skip 10 seconds" and type `TTL offer` again.
2. Type `EXPIRE offer 600`. Did the time get longer?
3. Type `SET offer chair`, then `TTL offer`. What happened to the end time?
4. Type `EXPIRE offer 5`, press "Skip 10 seconds", and type `GET offer`.

:::reveal What you should see
1. First 60, then about 50.
2. Yes. A new `EXPIRE` replaces the old time. Now it is 600 seconds from this moment.
3. The answer is -1. The `SET` removed the end time.
4. The answer is `(nil)`. The time is over, so nobody can read the key any more.
:::

## application: Only if it gets longer

Sometimes several programs set the time of the same key. Then a condition helps. It is one word at the end of `EXPIRE`:

| Word | Redis sets the new time only if |
|---|---|
| `NX` | the key has no end time yet |
| `XX` | the key already has one |
| `GT` | the new end is later than the old one ("greater than") |
| `LT` | the new end is earlier than the old one ("less than") |

**Example.** A customer paid until the end of the month. A click on the site would set the time to only 30 minutes. With `EXPIRE customer:7 1800 GT`, a click can make the time longer, but never shorter.

A key without an end counts as "forever". So `GT` never changes it, and `LT` always does.

:::note trap
A time in the past deletes the key at once. This happens if you give `EXPIRE` a negative number, or if you use `EXPIREAT` with a moment that is over. The answer is still `(integer) 1`.
:::

## performance: What does an end time cost?

- **Memory:** 8 bytes for the moment, and a place in a second table. [The lesson about the cost of a key](/learn/memory-key-cost) has the details.
- **Time:** almost nothing. Redis doesn't start a clock for each key. It compares the moment with the time now when somebody asks for the key.

If only a part of a key should end, you can give a TTL to [one field of a hash](/learn/hashes-field-ttl) or to [one member of a set](/learn/sets-member-ttl).

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `expireGenericCommand()` in `expire.c` does the work of all four commands. It adds the time now to a number of seconds, and so gets the moment.
- `setExpire()` in `db.c` writes the moment in front of the key and puts the key into the second table.
- The file on the disk and the replicas get the moment too, as `PEXPIREAT`. So a key ends at the same time everywhere, also after a restart.

## check: Check yourself

:::quiz
? `TTL cart:5` answers -1. What does that mean?
- [ ] The key is gone
- [x] The key exists and has no end time
- [ ] The time is over since one second
> -2 would mean that there is no such key.
? A counter has a TTL of 60 seconds. A program runs INCR on it. What happens to the end time?
- [x] It stays as it was
- [ ] It starts again at 60 seconds
- [ ] It is removed
> INCR changes a part of the value, and the time stays. Only SET without KEEPTTL removes it.
? A key ends in 20 minutes. What does `EXPIRE key 600 GT` do?
- [ ] The key now ends in 10 minutes
- [x] Nothing, because 10 minutes is not later than 20
- [ ] The key now ends in 30 minutes
> GT means that the new end must be later than the old one. The answer is 0.
:::

## challenge: Three keys, three ends

:::challenge set-the-ends

## next: What happens when the time is over?

You can now say when a key ends. But does Redis really delete it at this moment? The next lesson shows that it often happens later, and why nobody notices.

## refs
- src: expire.c expireGenericCommand | EXPIRE and its three relatives
- src: expire.c parseExtendedExpireArgumentsOrReply | The words NX, XX, GT and LT
- src: db.c setExpire | Stores the moment
- doc: https://redis.io/docs/latest/commands/expire/ | EXPIRE
- doc: https://redis.io/docs/latest/commands/ttl/ | TTL
- doc: https://redis.io/docs/latest/commands/persist/ | PERSIST
