---
title: "The skip list: how Redis keeps things sorted"
minutes: 13
summary: A large sorted set must find a place in a very long list quickly. Up to version 8.10, Redis uses a skip list for that. It is a sorted list with extra levels that jump over many members at once. So Redis finds one of a million members with about 40 comparisons.
versions: This lesson is about Redis up to 8.10. Redis 8.12 keeps large sorted sets in a B+ tree instead, which has a lesson of its own in this module. It needs a skip list only for a moment while it runs ZUNION, ZINTER and ZDIFF.
objectives:
- Find a member in a skip list by hand, step by step
- Calculate how many members are on each level
- Explain why a skip list stays quick when it grows
concepts:
- Sorted set
- Member
- Score
- Linked list
- Skip list
- O(log N)
---
## problem: A place in the middle of a million

A game has a million players in a [[sorted set]], and the scores change thousands of times a second. Each time, Redis has to find the right place for a player among all the others.

Two simple ideas are both too slow:

- **One long row of members, side by side.** You find a place quickly. But to put in a new player, Redis would have to move all players behind that place. That is half a million on average.
- **A [[linked list]].** Each player only knows who comes next. Putting in a new player is quick. But to find the right place, Redis has to go through the list from the beginning. That is half a million steps on average.

## concept: A list with express levels

A [[skip list]] starts with a linked list and adds levels on top. Level 1 has all members. Level 2 has only some of them. Level 3 has even fewer, and so on.

It works like trains. The express train stops only at a few big stations. You take the express as far as you can. Then you change to a slower train for the last part.

To find a member:

1. Begin at the start, on the highest level.
2. Look at the next member on this level. If it isn't too far, go there.
3. If it is too far, or nothing comes next, go one level down.
4. Repeat this until you have found the member.

## example: Find fay

Here are eight players on three levels. The name of a player is on each level that the player is on. The number below is the score.

```text
level 3                      dev
level 2         bo           dev                  gus
level 1   ana   bo    chen   dev    eli    fay    gus    hana
          120   150   180    210    260    300    340    410
```

We look for `fay`, who has 300 points.

| Step | Level | Next member | What we do |
|---|---|---|---|
| 1 | 3 | dev, 210 | Not too far. Go to dev |
| 2 | 3 | nothing | Go one level down |
| 3 | 2 | gus, 340 | Too far. Go one level down |
| 4 | 1 | eli, 260 | Not too far. Go to eli |
| 5 | 1 | fay, 300 | Found |

We never looked at `ana`, `bo` or `chen`. With eight players this saves almost nothing. With many players it saves almost everything. In a test with the skip list of this course, a search needed this many comparisons on average:

| Members | A simple linked list | A skip list |
|---|---|---|
| 1,000 | 500 | about 20 |
| 1,000,000 | 500,000 | about 40 |

A thousand times as many members needed only twice as much work. This is what [[O(log N)]] means.

## concept: Who gets an extra level?

Redis decides it by chance, once, when a member is added. Every member is on level 1. Then Redis draws a random number. In 1 of 4 cases the member gets one more level, and Redis draws again. In the other cases it stops.

So each level has about a quarter of the members of the level below.

**An example with numbers.** A skip list has 1,600 members:

| Level | Calculation | Members on this level |
|---|---|---|
| 1 | all | 1,600 |
| 2 | 1,600 ÷ 4 | about 400 |
| 3 | 400 ÷ 4 | about 100 |
| 4 | 100 ÷ 4 | about 25 |

Why by chance? Because then the order in which members arrive doesn't matter. If players come in from the lowest score to the highest, the levels are still spread well. Redis never has to tidy up the list.

## visual: Search, add and move

:::lab skiplist lanes

1. Press "Search" to find `fay`. Press "Step back" until you are at step 0. Then follow the search with "Step forward". It uses the same arrows as the example "Find fay". At the end the lab also checks the member after `fay`.
2. Choose 4 under "Levels" and press "Add". What changes in the picture?
3. Choose `fay` under "Member to find or change". Press "Score +5". Then press "Score +150". What is the difference?

:::reveal What you should see
1. Redis goes to `dev`, then two levels down, then to `eli` and `fay`. After it has reached `fay`, it looks once more at `gus` to be sure that it can stop. That makes 5 comparisons. A simple list needs 6.
2. `ivy` is added with 275 points, between `eli` and `fay`. The picture gets a level 4, and `ivy` is the only member on it. By chance, this would happen to only about 1 of 64 new members.
3. With 5 more points, `fay` stays between the same neighbours, so Redis only changes the number. With 150 more points, `fay` passes other players. Redis takes `fay` out of the list and puts it back in at the new place.
:::

## internals: In the source code

This part is for people who like to read code. The file is `t_zset.c`, and this function decides how many levels a new member gets:

```c
static int zslRandomLevel(void) {
    static const int threshold = ZSKIPLIST_P * RAND_MAX;   /* 0.25 */
    int level = 1;
    while (random() < threshold)
        level += 1;
    return (level < ZSKIPLIST_MAXLEVEL) ? level : ZSKIPLIST_MAXLEVEL;
}
```

`ZSKIPLIST_P` is 0.25, so 1 of 4. `ZSKIPLIST_MAXLEVEL` is 32. That is enough for far more members than fit into memory.

The skip list of Redis can do three things that the original idea of William Pugh didn't have:

- **Two members can have the same score.** Then Redis compares their names byte by byte. So `ana` comes before `bo`.
- **It can go backwards.** On level 1, each member also knows who comes before it. Redis uses this for the highest scores first (`ZRANGE ... REV`).
- **It knows how far each arrow jumps.** Redis uses this to calculate a position. [Another lesson of this module](/learn/zset-ranks) shows how.

## performance: What the levels cost

Every level needs two numbers of 8 bytes for each member on it: where the next member is, and how far away it is. A member is on about 1.33 levels on average (1 + 1/4 + 1/16 + ...). So the levels cost about 1.33 × 16 = 21 bytes for each member. The score, the way back and the name of the member come on top.

A search is almost always quick. Because the levels are random, one search can need more steps than another. But with a million members, a really bad skip list is so unlikely that you can ignore it.

## check: Check yourself

:::quiz
? About how many of 1,000,000 members are on level 3?
- [ ] 250,000
- [x] 62,500
- [ ] 3,000
> A quarter of all members is on level 2: 250,000. A quarter of those is on level 3: 62,500.
? A skip list grows from 1,000 to 1,000,000 members. How much longer does a search take?
- [ ] About 1,000 times as long
- [x] About twice as long
- [ ] Exactly as long as before
> The table shows about 20 and about 40 comparisons. The work grows very slowly, because each level jumps over more members.
? How does Redis decide on how many levels a new member is?
- [ ] By its score: a higher score gets more levels
- [x] By chance
- [ ] It counts the members and puts every fourth one higher
> A random number decides. So the levels are spread well, in whatever order the members arrive.
:::

## challenge: Count the members on a level

:::challenge skiplist-levels

## next: One structure isn't enough

You know how Redis finds a place in a sorted list. But what if you only know the name of a player and want the score? The skip list is sorted by score, so it can't help there. The next lesson shows what Redis keeps beside it.

## refs
- src: t_zset.c zslRandomLevel | How many levels a new member gets
- src: t_zset.c zslInsertNode | Finds the place and puts the member in
- src: t_zset.c zslUpdateScore | Changes a score, with or without a move
- src: server.h zskiplistNode | What is stored for each member
- src: server.h ZSKIPLIST_P | The chance of one more level: 0.25
- src: server.h ZSKIPLIST_MAXLEVEL | The most levels: 32
- doc: https://redis.io/docs/latest/develop/data-types/sorted-sets/ | Sorted sets
- doc: https://dl.acm.org/doi/10.1145/78973.78977 | The original article by William Pugh: Skip Lists (1990)
