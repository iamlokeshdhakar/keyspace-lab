---
title: How expired keys are removed
minutes: 14
summary: When the time of a key is over, nobody can read it any more. But Redis doesn't always delete it at the same moment. It deletes an expired key when somebody asks for it, or when its own cleaning finds it. Until then, the key still uses memory.
versions: Before Redis 6, the cleaning worked with other numbers. It picked keys at random and repeated when more than 25% of them had expired. Older articles still describe this.
objectives:
- Explain why an expired key can still use memory
- Name the two ways in which Redis deletes expired keys
- Say when the cleaning goes on and when it stops
concepts:
- TTL
- Expire
- Lazy expiration
- Active expiration
- Main thread
---
## problem: The keys are gone, but the memory is not

A server has 1,000,000 keys that live for one day. A program saves 40,000 more keys, and each of them has a [[TTL]] of 60 seconds.

Two minutes later you check. `GET` on any of the 40,000 keys answers `(nil)`, so they are gone. Then you ask for the number of keys in memory, with the command `DBSIZE`. You expect 1,000,000. But the answer is more than 1,039,000. Almost all of the expired keys are still in memory.

Have they expired or not?

## concept: Expired is not the same as deleted

For each key with a TTL, Redis stores the moment when its time is over. It doesn't set an alarm for each key, because with millions of keys that would be too much work. So nothing happens at that moment. Redis deletes the key later, in one of two ways.

Think of the food in a fridge:

- **You take out the milk, see that it is too old, and throw it away.** Redis does the same. When a command asks for a key, Redis first looks at the time. If it is over, Redis deletes the key and answers as if it had never been there. This is called [[lazy expiration]].
- **Every evening you check one part of the fridge and throw away what is too old.** Redis does this too. Ten times a second, it checks some of the keys with a TTL and deletes the expired ones. This is called [[active expiration]].

The first way makes sure that nobody ever reads an expired value. The second way gives back the memory of keys that nobody asks for any more.

## example: Watch DBSIZE

Imagine that the cleaning is off. `PX 1` gives a key a TTL of one millisecond, so `x` and `y` expire at once:

```redis
SET city Pune
SET x 1 PX 1
SET y 1 PX 1
DBSIZE
```

`DBSIZE` answers `(integer) 3`. It counts all keys in memory, also expired ones. Now somebody asks for `x`:

```redis
GET x
DBSIZE
```

`GET` answers `(nil)`, and `DBSIZE` now answers `(integer) 2`. The `GET` found out that the time of `x` was over, and Redis deleted the key.

It doesn't have to be `GET`. Every command that looks for a key does this. `EXISTS` asks whether keys exist, and it can check several at once: `EXISTS y z` looks for `y` and `z`. It answers how many of them it found.

One command is different. `KEYS *` lists the names of all keys. It leaves out expired keys, but it doesn't delete them.

## visual: Watch the keys expire

Each square in this lab is one key. A coloured square can still be read, and its colour shows how much time is left. A red square has expired but is still in memory. An empty square is deleted.

:::lab expiration

1. Turn "Background cleaning" off. Press "1 second later" ten times. How many keys have expired, but are still in memory?
2. Press one of the red squares. Which number changes?
3. Turn "Background cleaning" on again and press "0.1 seconds later" once. What does the list "What happened" say?
4. Choose "all 10 s" as the TTL. Press "1 second later" ten times. What happens at 10 seconds?

:::reveal What you should see
1. 37 of the 80 keys are red. They use memory, although nobody can read them.
2. "Deleted by a read" goes to 1. Your read deleted the key.
3. One cleaning deleted all the other red keys, in several rounds. The next step explains the rounds.
4. All 80 keys expire at the same moment, and one cleaning has to delete all of them. With 80 keys nobody notices. With a million keys, the clients have to wait.
:::

## concept: How the cleaning works

The cleaning doesn't look at all keys, because that would take too long. It works in rounds:

1. Check about 20 keys that have a TTL.
2. Delete those that have expired.
3. If more than 10% of the checked keys had expired, start the next round at once. There are probably more.
4. If not, stop. Go on a tenth of a second later.

**An example with numbers.** In round 1, 5 of 20 keys have expired. That is 25%, so Redis starts round 2. There, 3 of 20 have expired. That is 15%, so Redis starts round 3. Now 1 of 20 has expired. That is 5%, so Redis stops.

The cleaning remembers where it stopped, and the next one goes on from there. So after some time it has seen every key.

**Back to the story at the beginning.** Only 40,000 of 1,040,000 keys had expired. That is about 4%. So in most rounds Redis found no expired key, or only one, and it stopped after one round. At this speed it checks about 200 keys in a second. That is why most of the 40,000 keys were still there after two minutes.

:::note
The rounds also stop when the time is up. The cleaning may use at most 25% of the time of the [[main thread]]: 25 of every 100 milliseconds. Redis also does short extra cleanings of up to 1 millisecond. It does so if the last cleaning had to stop early, or if many keys have expired.
:::

## performance: When a million keys expire together

If a million keys expire in the same second, every round finds many expired keys. So the cleaning uses all the time that it may use, again and again. For a quarter of the time, no command can run. Your users see slower answers.

It is better if the keys don't all expire at the same moment. [The last lesson of this module](/learn/expiration-in-practice) shows how to do that.

**Should you change the settings?** Look at `expired_stale_perc` in `INFO stats`. It is an estimate of how many percent of the keys with a TTL have expired but are still in memory. With the normal settings, Redis tries to keep it below about 10.

If it stays above 10, and you need the memory, raise `active-expire-effort`. The normal value is 1, and the highest is 10. With 10, Redis checks more keys in each round and goes on until only about 1% are expired. But it may then use up to 43% of the time of the main thread.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `expireIfNeeded()` in `db.c` is the lazy way. Commands call it, through `lookupKey()`, before they use a key.
- `activeExpireCycle()` in `expire.c` is the cleaning. `serverCron()` starts the long version ten times a second. `beforeSleep()` starts the short version.
- The number 10 in `hz 10` is the setting for "ten times a second".
- Keys with a TTL are also in a second table. The cleaning goes through this table, so it doesn't see keys without a TTL at all.

## check: Check yourself

:::quiz
? The time of a key was over 5 seconds ago, and nobody has touched the key since. Can a GET still return its value?
- [ ] Yes, until the cleaning finds the key
- [x] No, because GET checks the time first
- [ ] Yes, but only once
> Redis looks at the time before it answers. If the time is over, it deletes the key and answers (nil).
? Why does Redis need the cleaning, if every read already checks the time?
- [ ] So that nobody reads an old value
- [x] Because nobody asks for some keys again, and they would use memory forever
- [ ] So that the computer has the right time
> Reads take care of keys that somebody asks for. The cleaning takes care of all the others.
? The cleaning checks 20 keys, and 1 of them has expired. What happens next?
- [ ] It starts the next round at once
- [x] It stops, and goes on a tenth of a second later
- [ ] It checks all other keys
> 1 of 20 is 5%. Only above 10% does it start another round at once.
:::

## challenge: Remove the expired keys

:::challenge lazy-expire

## next: Get a message when a key expires

You know that Redis often deletes a key later than its time. This matters for programs that wait for the end of a key. The next lesson shows how Redis can send them a message, and why this message can be late.

## refs
- src: db.c expireIfNeeded | Checks the time when a key is used
- src: expire.c activeExpireCycle | The cleaning
- src: expire.c ACTIVE_EXPIRE_CYCLE_KEYS_PER_LOOP | 20 keys in each round
- src: expire.c ACTIVE_EXPIRE_CYCLE_ACCEPTABLE_STALE | The limit of 10%
- src: expire.c ACTIVE_EXPIRE_CYCLE_SLOW_TIME_PERC | At most 25% of the time
- doc: https://redis.io/docs/latest/commands/expire/ | EXPIRE, and how Redis deletes expired keys
