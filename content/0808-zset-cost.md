---
title: "What a sorted set costs: time and memory"
minutes: 12
summary: Almost every command on a sorted set stays quick, also with millions of members. Only commands that read or remove many members take long. For memory, the version of your server matters. The B+ tree of Redis 8.12 needs less than half of the memory of a skip list.
versions: The times were measured on a Redis 7.0.15 server, which uses a skip list. The numbers of the B+ tree are calculated with the rules of 8.12. They were not measured.
objectives:
- Say which commands get slow with a long list
- Estimate the memory of a sorted set before you build it
- Keep a list of high scores from growing forever
concepts:
- Sorted set
- O(1)
- Skip list
- B+ tree
- Main thread
- Block of memory
---
## problem: Will it still work with ten million players?

Your game has a thousand players today. The list of high scores is quick and small. Next year there may be ten million. Two questions come up before you build on it:

- Will `ZADD` and `ZRANK` still be quick?
- How much memory will the list need?

You don't have to guess. Both can be calculated.

## concept: How the work grows

[[O(1)]] means that the work stays the same, however long the list is. O(log N) means that it grows very slowly: a thousand times as many members need only about twice as much work.

| Command | Work |
|---|---|
| `ZSCORE`, `ZCARD` | O(1) |
| `ZADD`, `ZINCRBY`, `ZREM`, `ZRANK`, `ZCOUNT` | O(log N) |
| `ZPOPMIN`, `ZPOPMAX` | O(log N) for each member that they take out |
| `ZRANGE` | O(log N) to find the first member, then one step for each member in the answer |
| `ZREMRANGEBYRANK`, `ZREMRANGEBYSCORE` | O(log N), then one step for each member that is removed |
| `ZUNIONSTORE`, `ZINTERSTORE` | Go through whole sorted sets |

So the length of the list hardly matters. What matters is how many members a command reads, removes or combines.

## example: Measured with a million members

Averages on a Redis 7.0.15 server with a million players. 1 µs is a millionth of a second. Other computers give other times.

| Command | Time |
|---|---|
| `ZSCORE` | 1.3 µs |
| `ZADD` with a new member | 3.2 µs |
| `ZINCRBY` | 3.3 µs |
| `ZRANK` | 3.7 µs |
| `ZRANGE` with 10 members from the middle | 4.7 µs |
| `ZRANGE` with all members | 452,000 µs |

The first five need a few µs. The last one stops all other clients for almost half a second.

## visual: Two structures side by side

This lab puts the same members into a [[skip list]] (Redis up to 8.10) and into a [[B+ tree]] (Redis 8.12). It counts how many blocks of memory Redis has to read, and how many bytes each member needs.

:::lab zset-tree compare

1. Look at the line "Read 100 members by place (ZRANGE)". How many blocks are it in the two structures?
2. Move "Members that you read in one range" to 1. Is the difference still big?
3. Compare the bytes for each member.
4. Choose "From low to high". What happens to the number of blocks in the B+ tree?

:::reveal What you should see
1. More than 110 in the skip list, and 3 or 4 in the B+ tree. In a skip list, every member has a block of its own.
2. It is smaller now. For one member, both structures need only a few blocks. So the B+ tree helps most when you read many neighbours.
3. About 70 bytes in the skip list, and less than 30 in the B+ tree. The names in the lab are short, like `player:42`.
4. It gets smaller, because full leaves stay full. The bytes for each member hardly change, because Redis gives a half-empty leaf less memory.
:::

## example: Estimate your list

The bytes for each member depend on the length of the names. For short names, you can calculate with these numbers from the lab:

- Redis up to 8.10: about 70 bytes for each member
- Redis 8.12: about 27 bytes for each member

**An example.** A list with 10 million players:

```text
skip list:   10,000,000 × 70 bytes = 700 MB
B+ tree:     10,000,000 × 27 bytes = 270 MB
```

Older versions can need more. On our Redis 7.0.15 server, a million players with names like `player123456` needed 110 bytes each.

This is only an estimate. To know it exactly, add 100,000 of your real members and ask `MEMORY USAGE board`.

## application: Keep the list short

Do you really need all ten million players in one list? Often only the best are shown.

```redis
ZADD top 4300 fay
ZREMRANGEBYRANK top 0 -1001
```

`ZREMRANGEBYRANK` removes members by place, counted from the lowest score. `0 -1001` means: from the lowest one up to the one before the last 1,000. So only the best 1,000 stay. If there are fewer than 1,001 members, nothing happens.

Other ways to keep lists short:

- **One list for each week,** such as `top:2026-52`, with a [[TTL]]. Old lists disappear by themselves.
- **Short names.** Use the number of a player as the member, and keep the full name in a [[hash]].
- **Remove old entries.** If the score is a time, `ZREMRANGEBYSCORE` removes everything before a certain moment.

## internals: Where the bytes go

This part is for people who like to read code. You don't need it for the questions.

- In Redis 8.6 to 8.10, each member has one `zskiplistNode`. It holds the score, an address backwards, 16 bytes for each level, and the name. The hash table needs 8 bytes for its bucket, and sometimes 16 more for a chain.
- In Redis 8.12, a leaf stores the name of each member with its length. It adds 2 bytes for the place in the leaf, 1 byte from the hash of the name, and a few bits for the score.
- The index of names needs 4 bytes for each place in most trees, and 6 in very big ones. Some of its places are always empty.

## check: Check yourself

:::quiz
? A list grows from a thousand to a million members. What happens to ZADD?
- [ ] It gets about a thousand times slower
- [x] It gets only a little slower
- [ ] It gets faster
> The work is O(log N). A thousand times as many members need about twice as many comparisons.
? Which command can stop a server with a list of a million members?
- [ ] ZRANK board ana
- [x] ZRANGE board 0 -1
- [ ] ZRANGE board 0 9 REV
> It reads and sends all members. The others touch only a few.
? What does the change to Redis 8.12 bring for a large sorted set?
- [x] The same answers with less memory
- [ ] New commands that you must use
- [ ] A limit of 96 members
> 96 is the most for one leaf, and a tree has as many leaves as it needs.
:::

## challenge: Estimate the memory

:::challenge estimate-zset

## next: What does one key cost?

This was the last lesson about how Redis stores each type of data. The next lesson begins the part about memory: it calculates how many bytes a single key needs.

## refs
- src: server.h zskiplistNode | One member in a skip list
- src: zset_btree.c zbtScoreInsertAt | One member in a leaf
- src: t_zset.c zremrangebyrankCommand | ZREMRANGEBYRANK
- doc: https://redis.io/docs/latest/commands/zremrangebyrank/ | ZREMRANGEBYRANK
- doc: https://redis.io/docs/latest/commands/memory-usage/ | MEMORY USAGE
- doc: https://redis.io/docs/latest/develop/data-types/sorted-sets/ | Sorted sets, with a part about speed
