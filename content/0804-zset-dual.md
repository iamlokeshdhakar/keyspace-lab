---
title: Why a sorted set is stored twice
minutes: 11
summary: People ask a sorted set two kinds of questions. "What is Ana's score?" starts with a name. "Who are the top ten?" starts with the order. No single structure answers both quickly, so Redis keeps two. One finds a member by name, and the other keeps all members in order.
versions: This lesson describes the skip list and the hash table of Redis up to 8.10. Before 8.6, both pointed to a separate block with the name of the member. Since 8.6 the name is stored in the skip list. Redis 8.12 also keeps two structures, but smaller ones, and has a lesson of its own.
objectives:
- Say which structure answers which command
- Follow a change of a score through both structures
- Explain why two structures don't need twice the memory
concepts:
- Sorted set
- Score
- Rank
- Skip list
- Hash table
- Pointer
---
## problem: Two questions about the same data

A game keeps its high scores in a sorted set. Players ask two questions:

- **"How many points does Ana have?"** You know a name and look for the score.
- **"Who are the top ten?"** You know the places and look for the names.

The [[skip list]] from the last lesson is sorted by score. It answers the second question quickly. But it can't help with the first one: to find Ana by name, Redis would have to look at every member.

## concept: Two lists with the same people

Think of a teacher with 300 students. The teacher has two lists. One list is sorted by name, to find the mark of a student. The other list is sorted by mark, to see who is best.

A large sorted set in Redis works in the same way:

- **A [[hash table]] finds a member by name.** You give it a name, and it leads directly to this member and its [[score]]. This takes the same time for ten members and for a million.
- **A skip list keeps all members in the order of their scores.**

When you add, change or remove a member, Redis updates both. When you read, Redis uses the structure that is quicker for this question. Sometimes it uses one after the other.

## concept: Which structure does what?

| Command | Hash table | Skip list |
|---|---|---|
| `ZSCORE`: read a score | Finds the member | Not used |
| `ZRANGE`: read places in order | Not used | Finds the first place, then goes from neighbour to neighbour |
| `ZRANK`: find a member's position | Finds the member | Calculates the position |
| `ZADD` with a new member | Checks that the name is new, then remembers it | Puts the member in the right place |
| `ZADD` or `ZINCRBY` with an old member | Finds the member | Moves it, if its place changes |
| `ZREM`: remove a member | Finds it and removes it | Removes it |

`ZRANK` is a good example of how the two work together. You give a name. The hash table finds this member. Then the skip list says which position it has.

## visual: See which structure is used

The lab has eight players. The upper panel is the skip list, and the lower panel is the hash table.

:::lab skiplist dual

1. Press "Read the score (ZSCORE)". Which panel is marked as used?
2. Press "Find the position (ZRANK)". What is different?
3. Press "First three players (ZRANGE)".
4. Press "Add 60 points (ZINCRBY)" for `dev`. Look at both panels. Which one changes?

:::reveal What you should see
1. Only the hash table. The score is stored with the member, so Redis doesn't need the skip list.
2. Both panels are used. The hash table finds `dev`. The skip list gives the position. The answer is 3, because three players have fewer points.
3. Only the skip list. No name was given, so there is nothing to look up in the hash table.
4. The skip list changes: `dev` now has 270 points and stands behind `eli`. In the hash table, `dev` stays in the same bucket. The place in the hash table depends only on the name.
:::

## performance: Not twice the memory

The name of each member is stored only once. Since Redis 8.6 the hash table holds just the address of the member, which is 8 bytes. So the second structure costs roughly one or two addresses for each member, and not a second copy of all names and scores.

A small sorted set doesn't need two structures. As a [[listpack]], it is short enough to be read from the beginning for every question.

## internals: Changing a score

This part is for people who like to read code. In the source code up to 8.10, the two halves are `dict` (the hash table) and `zsl` (the skip list), in the [[struct]] `zset`.

When a score changes, Redis calls `zslUpdateScore()`. It first looks at the two neighbours:

- **The new score still fits between them.** Redis writes the new number and is finished.
- **It doesn't fit.** Redis takes the member out of the skip list and puts it in again at the right place.

In Redis 8.6 to 8.10 the hash table doesn't change in either case, because it still leads to the same member.

## check: Check yourself

:::quiz
? On Redis 8.10, a large sorted set gets the command ZSCORE. Which structure answers it?
- [x] The hash table
- [ ] The skip list
- [ ] The listpack
> You give a name. The hash table is the structure that finds a member by name.
? Ana's score goes from 500 to 501. The next player has 700. What changes in the skip list?
- [ ] Ana is taken out and put in again
- [x] Only the number that is stored for Ana
- [ ] The places of all players after Ana
> Ana stays between the same two neighbours, so nothing has to move.
? Why does Redis keep two structures for one sorted set?
- [ ] As a backup, in case one of them is damaged
- [x] One finds a member by name, and the other keeps the order
- [ ] One is for reading, and the other is for writing
> Every change updates both. Each read uses the one that fits the question.
:::

## challenge: Who answers?

:::challenge which-structure

## next: What position am I in?

You know that a hash table finds a member and a skip list keeps the order. In the lab, `ZRANK` gave a position without counting all players. The next lesson shows how that works.

## refs
- src: server.h zset | The two structures side by side: dict and zsl
- src: t_zset.c zsetAdd | One change that updates both
- src: t_zset.c zsetDictType | The hash table holds the address of each member
- src: t_zset.c zslUpdateScore | Changes a score, with or without a move
- doc: https://redis.io/docs/latest/develop/data-types/sorted-sets/ | Sorted sets
- doc: https://redis.io/docs/latest/commands/zscore/ | ZSCORE
- doc: https://redis.io/docs/latest/commands/zincrby/ | ZINCRBY
