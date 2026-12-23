---
title: What a sorted set is, and what you can do with it
minutes: 12
summary: A sorted set is a set in which every member has a number, the score. Redis always keeps the members in the order of their scores. So you can read the top ten at any moment, also when the scores change all the time. High scores are the best-known use, but times and priorities work too.
objectives:
- Add members, change scores and read the best ones
- Say what happens when two members have the same score
- Find uses for a sorted set beyond high scores
concepts:
- Sorted set
- Member
- Score
- Rank
- Atomic
- Floating-point number
---
## problem: The top ten, all the time

A game shows its ten best players. It has a million players, and their points change thousands of times a second.

A normal database can sort all players by points. But if it has to do that for every visitor, it needs too much time. You could save the finished top ten for a minute. Then a player gets a new record and doesn't see it.

What you want is a list that is always sorted, also right after a change.

## concept: A set with numbers

A Redis **sorted set** is like a [[set]]: each [[member]] is in it only once. But each member also has a number, the [[score]]. Redis keeps all members in the order of this number, from the lowest to the highest.

| Score | Member |
|---|---|
| 120 | ana |
| 150 | bo |
| 180 | chen |

If a score changes, Redis moves the member to its new place at once. So the list is always sorted, and nobody has to sort it when you read it.

**What if two members have the same score?** Then Redis compares their names, byte by byte. So `ana` comes before `bo`. Capital letters come before small ones: `Zed` comes before `ana`.

## example: The first commands

```redis
ZADD game 120 ana 150 bo 180 chen
ZINCRBY game 40 ana
ZSCORE game ana
ZRANGE game 0 1 REV WITHSCORES
ZREM game bo
```

1. `ZADD` adds three players to the key `game`. The score comes before the name. The answer is `3`, because three members are new.
2. `ZINCRBY` gives `ana` 40 more points. The answer is her new score, `"160"`. The command is [[atomic]], so no points get lost when two arrive at the same moment.
3. `ZSCORE` reads the score of one player: `"160"`.
4. `ZRANGE` reads the two best players. The next section explains it.
5. `ZREM` removes a player. The answer `1` says how many were removed.

If you use `ZADD` for a member that is already there, Redis changes the score. The answer is `0` then, because nobody is new.

## example: Read the best two

`ZRANGE` reads several members in order. Here is what each part means:

| Part | Meaning |
|---|---|
| `game` | The key |
| `0 1` | From place 0 to place 1. Counting starts at 0, so these are two players |
| `REV` | Count from the highest score. The word is short for "reverse". Without it, the lowest score comes first |
| `WITHSCORES` | Also send the scores, not only the names |

The answer has the name and then the score of each player:

```text
1) "chen"
2) "180"
3) "ana"
4) "160"
```

`ZRANGE game 0 -1` reads the whole list, because `-1` means the last place.

## experiment: Run a small game

:::lab terminal zset

1. Type `ZADD game 120 ana 150 bo`, and then `ZADD game 135 chen`. In which order are they stored?
2. Type `ZADD game 200 ana`. What is the answer, and why?
3. Type `ZRANGE game 0 0 REV WITHSCORES`. Who is the best player?
4. Type `ZRANK game bo`. What does the number mean?
5. Type `ZADD game GT 100 ana`, and then `ZSCORE game ana`. What did `GT` do?

:::reveal What you should see
1. ana, chen, bo. Redis put `chen` between the other two.
2. `0`. Ana was already there, so Redis only changed her score.
3. ana with 200 points.
4. `1`. It is the position of `bo` from the lowest score, and counting starts at 0. `ZREVRANK` counts from the highest score.
5. Nothing has changed: ana still has 200. `GT` means "greater than". Redis changes the score only if the new one is higher. This is useful for personal records.
:::

## application: More than high scores

The score is just a number. So you can use a sorted set for anything that has an order:

- **Time.** Use the time of an event as its score. Then you can read all events between two moments. Many [[rate limiters|rate limiter]] work like this.
- **Priority.** Give each job a number for its importance. `ZPOPMIN jobs` takes out the job with the lowest number.
- **Places on a map.** `GEOADD` turns a position on the map into one number and uses it as the score.

:::note trap
Don't use very long numbers, such as 19-digit IDs, as scores. A score is a [[floating-point number]]. It is exact for whole numbers up to 9,007,199,254,740,992. Above that it is rounded: 9007199254740993 becomes 9007199254740992. Use such an ID as the name of the member. Numbers like 0.1 are rounded a little too. For money, count in cents.
:::

## internals: What ZADD does

This part is for people who like to read code. You don't need it for the questions.

- `zaddGenericCommand()` does the work of `ZADD` and `ZINCRBY`. It first checks all scores. If one of them is not a number, Redis changes nothing.
- It calls `zsetAdd()` for each member. This function says whether the member is new, has a new score, or is the same as before.
- `zremCommand()` removes members, and deletes the key when the last one is gone.

## check: Check yourself

:::quiz
? The sorted set holds ana with 120 points. You run `ZADD game 150 ana`, and the answer is 0. What happened?
- [ ] Nothing, because ana is already there
- [x] Ana has 150 points now. The 0 says that no new member was added
- [ ] Ana has 270 points now
> ZADD replaces the score. To add points to the old score, use ZINCRBY.
? Two players have the same score. Who comes first?
- [ ] The player who was added first
- [x] The one whose name comes first when Redis compares the bytes
- [ ] Nobody knows
> So the order is always the same, and every member has one clear position.
? Every event has a time. You want all events of the last hour. How can a sorted set help?
- [ ] Use the name of the event as the score
- [x] Use the time as the score, and read the part from one hour ago until now
- [ ] It can't, because a score must be a number of points
> A time can be written as a number, for example in seconds. Then the events are sorted by time.
:::

## challenge: Run a list of high scores

:::challenge leaderboard

## next: What is behind it?

You can add members, change scores and read the best ones. The next lesson looks inside. A small sorted set is one packed block. A large one needs more, and the form depends on the version of your server.

## refs
- src: t_zset.c zaddGenericCommand | ZADD and ZINCRBY
- src: t_zset.c zsetAdd | Adds one member or changes its score
- src: t_zset.c zremCommand | ZREM
- doc: https://redis.io/docs/latest/develop/data-types/sorted-sets/ | Sorted sets
- doc: https://redis.io/docs/latest/commands/zadd/ | ZADD
- doc: https://redis.io/docs/latest/commands/zincrby/ | ZINCRBY
- doc: https://redis.io/docs/latest/commands/zrange/ | ZRANGE
