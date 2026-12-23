---
title: "What a set costs: time and memory"
minutes: 14
summary: Work on one member is quick, even in a set with millions. Finding what several sets share is cheap if one of them is small, because Redis starts with the smallest set. Putting big sets together is always a lot of work, and all other clients wait while Redis does it.
versions: The times were measured on a Redis 7.0.15 server. SINTERCARD came with Redis 7.0.
objectives:
- Estimate how much work a command is before you run it
- Explain why one small set makes SINTER quick
- Keep big calculations with sets from slowing down other clients
concepts:
- Set
- Intersection
- Union
- Difference
- O(1)
- Main thread
---
## problem: Ana has 200 friends, Ben has 5 million

A website shows which friends two people share. Ana has 200 friends. Ben is famous and has 5 million.

```redis
SINTER friends:ana friends:ben
```

Is this command quick, or will it stop the server for a while? We tried it on our test server. It took 0.3 ms. That is very quick.

Then we put together two sets with a million members each, with `SUNION`. That took 1,186 ms, more than a second. No other client got an answer in that time. Both commands look almost the same. Why is one of them 4,000 times slower?

## concept: One member or all members

[[O(1)]] means that the work stays about the same, however big the set is. O(N) means that it grows with the set.

| Command | What it does | Work in a big set |
|---|---|---|
| `SADD`, `SREM`, `SISMEMBER`, `SMOVE` | One member | O(1) |
| `SCARD` | The number of members | O(1), because Redis stores this number |
| `SMISMEMBER` | Asks about some members | Grows with the number of members that you name |
| `SMEMBERS` | Reads all members | O(N) |
| `SINTER`, `SUNION`, `SDIFF` | Combines sets | The next section shows it |

`SMEMBERS` on a set with a million members took 316 ms. To read a big set in small pieces, use `SSCAN`. It works like `HSCAN`, which you know from the lesson about the cost of a hash.

## concept: SINTER starts with the smallest set

Redis sorts the sets by size. It takes the members of the smallest set, one by one. For each member it checks whether the next set has it too. If the answer is no, Redis goes on with the next member at once. One check is quick if the other set is a [[hash table]], also when that set is very big.

The number of checks is therefore at most:

**size of the smallest set × number of the other sets**

- Ana has 200 friends and there is one other set. That is at most 200 × 1 = 200 checks. The 5 million friends of Ben don't matter.
- You compare sets with 50, 8,000 and 90,000 members. There are two other sets. That is at most 50 × 2 = 100 checks.

You can write the sets in any order. Redis sorts them itself.

## concept: SUNION and SDIFF

**SUNION: every member counts.** Redis adds every member of every set to a new set. There is no way to skip one. For two sets with a million members, that is two million steps.

**SDIFF: usually as many checks as the first set has members.** For each member of the first set, Redis checks whether one of the other sets has it. So a big first set means a lot of work, even if the other set is tiny.

For three or more sets there is a second way for `SDIFF`. You will see it in the lab.

## experiment: Count the steps

The lab starts with 3 members in set A and 20 members in set B. "In all sets (SINTER)" is chosen.

:::lab set algebra

1. Look at "Checks made". Then press "Swap A and B". Does the number change?
2. Choose "In any set (SUNION)" and look at the number of steps.
3. Choose "Only in A (SDIFF)". Press "Swap A and B" again and compare the answers and the number of checks.
4. Press "One big set and two small ones". What does the text below the numbers say now?

:::reveal What you should see
1. No. There are 3 checks both times, because Redis always starts with the smaller set.
2. 23, because 3 + 20 = 23. Every member has to be added.
3. When A has 20 members, there are 20 checks and 19 members in the answer. When A has 3 members, there are 3 checks and 2 members in the answer. Here the order changes the question.
4. Redis uses way 2. It copies the 20 members of A, and then removes the 5 members of the small sets from the copy. That is 25 steps. Checking each member of A in both other sets could need 40.
:::

## example: The same rules on a real server

These are averages of five calls on a Redis 7.0.15 server. Other computers give other times.

| Command | Sets | Time |
|---|---|---|
| `SINTER` | 200 members and 5 million | 0.3 ms |
| `SDIFF` | 200 members first, then a million | 0.2 ms |
| `SDIFF` | A million first, then 200 | 688 ms |
| `SINTER` | A million and a million | 549 ms |
| `SUNION` | A million and a million | 1,186 ms |

Look at the two lines with `SDIFF`. The sets are the same, but the order is different. When the big set comes first, Redis has to check a million members, and most of them are in the answer.

## performance: Don't let others wait

Redis does this work on its [[main thread]]. What can you do about big sets?

- **Save the answer and use it again.** Calculate it once with `SUNIONSTORE`, and give the result a [[TTL]] of 60 seconds with `EXPIRE`. Then the work is done once a minute, and not for every visitor.
- **Ask a [[replica]].** This is another Redis server with a copy of the data. The copy can be a moment old. But the [[primary]] server stays free.
- **Ask for less.** Do you only need to know whether Ana and Ben share at least 10 friends? Then use this command:

```redis
SINTERCARD 2 friends:ana friends:ben LIMIT 10
```

`SINTERCARD` gives only the number of shared members. `2` says how many sets follow. `LIMIT 10` tells Redis to stop as soon as it has found 10. Since Redis 8.10 there are also `SUNIONCARD` and `SDIFFCARD`. The simulated server on this site doesn't know these three commands.

## application: How much memory?

The form of the set decides, as you know from the last lessons:

| The set holds | Form | Memory for each member |
|---|---|---|
| Up to 512 small whole numbers | intset | 2 to 8 bytes |
| Up to 128 short words | listpack | The letters and 2 bytes |
| More | hashtable | Usually 20 to 50 bytes for short members |

So a million small sets need little memory. One set with a million members needs tens of megabytes. That is no problem, if you know it before.

## internals: The two ways of SDIFF

This part is for people who like to read code. You don't need it for the questions.

The function `sunionDiffGenericCommand()` can calculate a difference in two ways:

1. **Way 1: check each member of the first set.** The cost is estimated as the size of the first set × the number of sets.
2. **Way 2: copy the first set, and then remove the members of all the others.** The cost is the number of all members together.

Redis divides the estimate for way 1 by two, because way 1 often stops early. Then it takes the cheaper way. An example with the sets from the lab, with 20, 3 and 2 members:

```text
way 1:  20 × 3 sets = 60, divided by two = 30
way 2:  20 + 3 + 2                       = 25   cheaper
```

With only two sets, way 1 always wins this comparison. For way 1, Redis also sorts the other sets, with the **biggest** first. A big set is more likely to have the member. Then Redis can stop, because one hit is enough to leave the member out.

## check: Check yourself

:::quiz
? Set A has 10 members, B has 1 million and C has 2 million. How much work is SINTER B C A?
- [ ] About 3 million checks
- [ ] About 1 million checks
- [x] At most 20 checks
> Redis starts with A, the smallest set. For each of its 10 members it checks the two other sets: 10 × 2 = 20.
? Which command has to go through every member of every set?
- [ ] SINTER
- [x] SUNION
- [ ] SISMEMBER
> Every member belongs in the answer, so Redis can't skip any. SISMEMBER asks only about one member.
? Every visitor of a page causes the same big SUNION. What helps the most?
- [ ] Write the smaller set first
- [x] Save the answer with SUNIONSTORE for a minute, and read only this
- [ ] Send the command twice, so that it is ready sooner
> The order doesn't matter for a union. If the answer is saved, the work is done once a minute and not for every visitor.
:::

## challenge: Count the checks

:::challenge count-checks

## next: Members that leave by themselves

You know which commands with sets are cheap. One question is left: who is online right now? The next lesson shows sets whose members disappear after some time.

## refs
- src: t_set.c sinterGenericCommand | SINTER, SINTERSTORE and SINTERCARD
- src: t_set.c sunionDiffGenericCommand | SUNION, and both ways of SDIFF
- src: t_set.c qsortCompareSetsByCardinality | Sorts the sets, the smallest first
- doc: https://redis.io/docs/latest/commands/sinter/ | SINTER
- doc: https://redis.io/docs/latest/commands/sunion/ | SUNION
- doc: https://redis.io/docs/latest/commands/sintercard/ | SINTERCARD
- doc: https://redis.io/docs/latest/commands/sscan/ | SSCAN
