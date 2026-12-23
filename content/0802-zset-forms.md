---
title: Small and large sorted sets
minutes: 10
summary: A small sorted set is one packed block of memory, the listpack. A large one has two parts, one for the order and one for the names. Up to Redis 8.10, the order is kept in a skip list. Since Redis 8.12 it is kept in a B+ tree. The commands and their answers are the same in all versions.
versions: The form for large sorted sets changed with Redis 8.12. This lesson says for each version what is stored. The listpack replaced an older packed form in Redis 7.0.
objectives:
- Say when a sorted set leaves the small form
- Tell from the version of a server which form a large sorted set has
- Bring a sorted set back to the small form
concepts:
- Sorted set
- Encoding
- Listpack
- Skip list
- B+ tree
- Hash table
---
## problem: One command, three answers

You ask three servers how they store the same key:

```redis
OBJECT ENCODING game
```

The first server answers `"listpack"`, the second `"skiplist"`, and the third `"btree"`. All three hold a list of high scores and answer every command in the same way. Why are there three forms? And which one do you have?

## concept: The small form

A small sorted set is a [[listpack]]: one block in which everything is side by side. You know this form from lists, hashes and sets. Here each member is followed by its score, and the pairs are sorted by score.

```text
| header | ana | 120 | bo | 150 | chen | 180 | end |
```

To find something, Redis reads the block from the beginning. With so few members that is quick. And the block needs almost no extra memory.

Redis leaves this form when it goes over **one** of two limits:

| Setting | Normal value | What it limits |
|---|---|---|
| `zset-max-listpack-entries` | 128 | The number of members |
| `zset-max-listpack-value` | 64 | The length of each name, in bytes |

## concept: The two large forms

A large sorted set must answer two kinds of questions quickly: "What is the score of ana?" and "Who are the best ten?". One structure alone can't do both well. So Redis uses two together:

| Your server | Finds a name | Keeps the order | `OBJECT ENCODING` |
|---|---|---|---|
| Up to Redis 8.10 | A [[hash table]] | A [[skip list]] | `skiplist` |
| Since Redis 8.12 | A small index of names | A [[B+ tree]] | `btree` |

The next lessons explain both. First comes the skip list, because very many servers use it, and it is easy to follow by hand. Then comes the B+ tree. The idea behind both is the same: jump over many members, so that you don't have to look at each one.

`INFO server` shows the version of your server in the line `redis_version`.

## visual: Cross the limit

In this lab a small sorted set may have only 4 members. It starts with three.

:::lab skiplist forms

1. Press "Add (ZADD)" once. Where does Redis put the new member?
2. Press it again. What is the encoding now, and what happens to the memory?
3. Press "Take out the highest (ZPOPMAX)" three times. Does the small form come back?
4. Choose "Redis 8.10 and older" and add two members again. Which two parts do you see now?

:::reveal What you should see
1. Between two others, at the place where its score belongs. There are 4 members, and the encoding is still listpack.
2. It is btree. The memory jumps from 64 to 584 bytes, because the large form has several blocks.
3. No. Only two members are left, but the form stays btree.
4. A skip list at the top, which is sorted by score, and a hash table below it, in which Redis finds a name. Together they need about 1 KB.
:::

## example: Back to the small form

Redis never goes back to the small form by itself when you remove members. But a command that saves its result as a **new** sorted set starts again with the small form, if it fits:

```redis
ZRANGESTORE game game 0 -1
```

`ZRANGESTORE` reads a part of a sorted set and saves it under a name. The first `game` is the new key, and the second one is where Redis reads. `0 -1` means all members. So the content stays the same, and the form is chosen again.

This works since Redis 6.2. A [[TTL]] of the old key is gone afterwards, because the key is new. (The terminal of this site doesn't know this command.)

## performance: One member too many

We stored players with names like `player17` on a Redis 7.0.15 server:

| Members | Form | Memory for the key |
|---|---|---|
| 128 | listpack | 1,840 bytes |
| 129 | skiplist | 15,744 bytes |

One more member made the key more than eight times as big. For one key that doesn't matter. But if you have a million small lists of high scores, one for each group of friends, keep them at 128 members or fewer. `ZREMRANGEBYRANK` can remove the lowest ones after each `ZADD`.

You can raise the limit. But in the small form, every command has to read the block from the beginning, and all other clients wait. Measure before you do that.

## internals: Where Redis chooses the form

This part is for people who like to read code. You don't need it for the questions.

- `zsetTypeCreate()` creates a new sorted set. If the number of members in the command and the first name are within the limits, it is a listpack. If not, it is a B+ tree at once.
- `zsetAdd()` adds a member. If the listpack would go over a limit, it calls `zsetConvertAndExpand()` first.
- In Redis 8.12 the skip list is still in the source code. `ZUNION`, `ZINTER` and `ZDIFF` use one for a moment while they collect their result.

## check: Check yourself

:::quiz
? A server runs Redis 8.12. What does OBJECT ENCODING say for a sorted set with a million members?
- [ ] skiplist
- [x] btree
- [ ] listpack
> Since 8.12, large sorted sets are kept in a B+ tree. Up to 8.10 the answer is skiplist.
? A sorted set has 20 members. You add one more, and its name has 100 letters. What happens?
- [ ] Nothing, because 21 members are far below the limit
- [x] The sorted set leaves the small form, because one name is too long
- [ ] Redis answers with an error
> There are two limits, and one is enough. 100 bytes is more than 64.
? You change from Redis 8.6 to 8.12. What do you have to change in a program that uses ZADD and ZRANGE?
- [x] Nothing, because the commands and the answers are the same
- [ ] You have to add all members again
- [ ] You have to sort the answers yourself
> Only the form in memory is new. Redis takes care of it.
:::

## challenge: Which form is it?

:::challenge which-form

## next: How do you keep a million players in order?

You know the forms of a sorted set. The next lesson opens the first large one, the skip list. It finds one of a million members with about 40 comparisons.

## refs
- src: t_zset.c zsetTypeCreate | Chooses the first form
- src: t_zset.c zsetConvertAndExpand | Changes the form
- src: redis.conf zset-max-listpack-entries | The limit of 128 members
- src: redis.conf zset-max-listpack-value | The limit of 64 bytes
- doc: https://redis.io/docs/latest/commands/object-encoding/ | OBJECT ENCODING
- doc: https://redis.io/docs/latest/commands/zrangestore/ | ZRANGESTORE
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/ | How to save memory
