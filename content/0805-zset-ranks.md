---
title: "Finding a rank: jumps that know their length"
minutes: 10
summary: Redis can tell a player "you are number 48,213" without counting everyone ahead. Each arrow in the skip list says how many places it jumps. So Redis only adds up the jumps on its way.
versions: The jumps with a length belong to the skip list, so to servers up to 8.10. Redis 8.12 has a B+ tree and stores numbers of members for the same purpose. ZRANK and its answers are the same in all versions.
objectives:
- Calculate a position by adding up jumps
- Say what ZRANK and ZREVRANK count
- Show a player together with the neighbours
concepts:
- Sorted set
- Skip list
- Rank
- Span
- Hash table
---
## problem: "You are number 48,213"

A game has a million players, and each of them wants to see their position:

```redis
ZREVRANK game ana
```

The simple way is to count everybody who has more points. That can be hundreds of thousands of steps, for every player who opens the page. On our test server, Redis found a position among a million members in about 4 µs, a few millionths of a second. It can't have counted them. What did it do?

## concept: Arrows that know how far they jump

In a [[skip list]], the upper levels jump over many members. Each arrow also stores a number: how many places it jumps. This number is called the [[span]].

When Redis searches for a member, it adds up the spans of all arrows that it uses. The sum says how many steps it is from the start to this member: the first member is 1 step away. Nobody has to be counted.

`ZRANK` counts from 0, so the first member has the [[rank]] 0. The sum of the spans counts from 1. That is why the answer is one less than the sum.

## example: Which position does eli have?

These are the eight players from the last lessons. The numbers after the plus signs are the spans.

```text
level 3   start +4 .................. dev
level 2   start +2 ... bo +2 ........ dev +3 ............... gus
level 1   start +1 ana +1 bo +1 chen +1 dev +1 eli +1 fay +1 gus +1 hana
```

1. Redis begins at the start on level 3. The arrow to `dev` jumps 4 places. The sum is 4.
2. On level 3 nothing comes after `dev`. On level 2 comes `gus`, which is too far. So Redis goes down to level 1.
3. The arrow to `eli` jumps 1 place. The sum is 4 + 1 = 5.

So `eli` is number 5 from the lowest score, and `ZRANK` answers 4.

`ZREVRANK` counts from the highest score. There are 8 players, and 8 - 5 = 3 have more points than `eli`. So `ZREVRANK` answers 3.

## visual: Add up the jumps

:::lab skiplist ranks

1. Press "Search" for `fay`. Which numbers are on the marked path, and what is their sum?
2. Choose `hana` and press "Search". Calculate what `ZRANK` will answer before you read it.
3. Add a member with the score 100. Then search for `hana` again. What has changed?

:::reveal What you should see
1. The numbers are 4, 1 and 1. The sum is 6, so `fay` is number 6, and `ZRANK` answers 5.
2. The path is 4 + 3 + 1 = 8, so the answer is 7.
3. The new member stands before all the others, so `hana` is now number 9. Only a few arrows had to change their number: on each level, the one that goes to or over the new member.
:::

## application: Show a player with the neighbours

Many games show you the player just above you and the one just below. First ask for the position, then read the places around it:

```redis
ZADD board 5200 ana 4950 bo 4820 chen 4700 dev 4650 eli 4300 fay
ZREVRANK board dev
ZRANGE board 2 4 REV WITHSCORES
```

`ZREVRANK` answers `3`. One place before and one place after are the places 2 to 4. The answer is `chen`, `dev` and `eli`.

What if the position is 0? Then nobody is before this player, and 0 - 1 is -1. For `ZRANGE`, -1 means the last place. So your program must use 0 in this case.

## performance: Why the numbers stay right

Each time a member is added or removed, some spans change. But Redis has to correct only the arrows that go to this place or over it. There is one such arrow on each level. So with a million members, that is about 10 to 15 arrows, and not half a million positions.

This is also why Redis doesn't store the position with each member. If a new player takes the first place, everybody else moves down by one. A million stored positions would all be wrong.

`ZCOUNT game 1000 2000` uses the same trick. It says how many members have a score between 1000 and 2000. Redis finds the position of the first and of the last one, and subtracts.

## internals: Counting from the other side

This part is for people who like to read code. You don't need it for the questions.

- `ZRANK` in Redis 8.6 to 8.10 calls `zslGetRankByNode()`. The [[hash table]] already knows where the member is. So Redis starts at the member and adds up the spans to the **end** of the list. The list has 8 members, and 3 come after `eli`. So `eli` is the 5th, and its rank is 4. Redis doesn't have to compare any names or scores on this way.
- `zslGetElementByRank()` goes the other way: from a position to a member. It begins at the start and goes right as long as the sum isn't larger than the place it looks for. `ZRANGE board 1000 1010` begins like this.
- `zcountCommand()` finds the first and the last member of a range and subtracts their positions.

## check: Check yourself

:::quiz
? A search for Ana uses arrows with the spans 4, 2 and 1. What does ZRANK answer?
- [ ] 7
- [x] 6
- [ ] 3
> The sum is 7, so Ana is number 7. ZRANK counts from 0, so its answer is one less.
? There are 100 players, and `ZRANK game bo` answers 99. What does `ZREVRANK game bo` answer?
- [x] 0
- [ ] 1
- [ ] 99
> ZRANK 99 means that 99 players have fewer points. So bo is the best player, and counting from the highest score starts at 0.
? Why doesn't Redis simply store the position with each member?
- [ ] Because a number needs too much memory
- [x] Because one new member at the front would change the positions of all the others
- [ ] Because a position can't be a whole number
> The spans are cheaper: only a few arrows have to be corrected for each change.
:::

## challenge: Add up the jumps

:::challenge add-spans

## next: One page after the other

You know how Redis finds a position. The next lesson goes the other way: it reads a part of the list, by place or by score, and turns the pages of a list that changes while you read.

## refs
- src: t_zset.c zslGetRankByNode | From a member to its position
- src: t_zset.c zslGetElementByRank | From a position to a member
- src: t_zset.c zcountCommand | ZCOUNT
- src: server.h zskiplistNode | Where the spans are stored
- doc: https://redis.io/docs/latest/commands/zrank/ | ZRANK
- doc: https://redis.io/docs/latest/commands/zrevrank/ | ZREVRANK
- doc: https://redis.io/docs/latest/commands/zcount/ | ZCOUNT
