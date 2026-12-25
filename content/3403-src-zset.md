---
title: The skip list and the B+ tree
minutes: 12
summary: Until Redis 8.10, big sorted sets were skip lists. Since 8.12, they are B+ trees. Both are still in the source code. You read how a member gets into each of them, and how a rank is found without counting all members.
versions: Big sorted sets are B+ trees since Redis 8.12. Before that, they are skip lists with a hash table.
objectives:
- Follow a new member into a skip list and into a B+ tree
- Calculate a rank like the code does
- Say why the skip list is still in the source code
concepts:
- Skip list
- B+ tree
- Rank
- Score
- Listpack
---
## problem: The function that is never called

You want to see how a leaderboard works. In `t_zset.c` you find `zslInsertNode()`. You set a breakpoint there and add 10,000 players. The debugger never stops.

Your server is Redis 8.12, and the work happens in another file: `zset_btree.c`. But the old code is still there. Is it dead?

## concept: Two ways to keep names in order

A [[skip list]] is like a railway with a local train and an express train. The express stops at only a few stations. You take it as far as you can, and then change to the local train.

A [[B+ tree]] is like a dictionary with many volumes. A list at the front says which volume has which letters. Inside the volume, everything stands in order on a few pages.

| | Skip list | B+ tree |
|---|---|---|
| File | `t_zset.c` | `zset_btree.c` |
| Pieces of memory | One for every member | One for up to 96 members |
| Finds a member by name with | A hash table | A table of its own |
| Finds a [[rank]] with | Numbers on the links | Numbers in the upper pages |

Small sorted sets are neither of the two. Up to 128 members with up to 64 bytes each are in one [[listpack]].

**And the old code?** Redis 8.12 still uses the skip list while it calculates `ZUNIONSTORE` and similar commands. The result is then stored as a tree. It is also a good first structure to read, because it is short.

## visual: Into the skip list

:::lab source zsl-insert

1. Go through the steps. What does Redis remember in `update[]`?
2. How many old nodes change when `ca` comes in?
3. How does Redis know the rank of `ca`, without counting all members?

:::reveal What you should see
1. For each level, the last node before the new one. Its link must change.
2. Only one: `bo`. `cy` notices nothing.
3. Every link knows over how many places it passes. On the way, Redis adds these numbers.
:::

## visual: Into the B+ tree

:::lab source btree-insert

1. Go through the steps. How many pages does Redis read on the way down?
2. What happens when the leaf is full?
3. Why does the last place of the whole set get special treatment?

:::reveal What you should see
1. One page on each level. A tree with 5,000 members has about three levels.
2. It is divided into two leaves. Then the page above has one child more.
3. Many scores are times and only go up. If Redis always cut full leaves in the middle, every leaf would stay half empty.
:::

## example: The rank of mia

A sorted set has 5,000 members. At which place from the top is mia?

:::lab source btree-rank

1. Go through the steps, and write down the numbers that Redis adds.
2. How many pages did Redis read?

:::reveal What you should see
1. 17 members in the same leaf, then 60 + 72, then 1,500. Together 1,649. From the other end this is 3,350.
2. Three. The other 1,649 members before mia were not read at all.
:::

## application: What this means for you

- **`OBJECT ENCODING`** tells you which one you have: `listpack`, `btree`, or `skiplist` on servers before 8.12.
- **`ZRANK` is quick** also with millions of members.
- **Changing a [[score]] a little is cheap.** If the member keeps its place, Redis writes only the new number. Otherwise it takes the member out and puts it in again.

## performance: Why the change?

In a skip list, every member is somewhere else in the memory. Going to the next one is a jump, and each jump can take about 100 ns.

In a leaf of the tree, up to 96 members lie side by side. So reading a range is much quicker, and there are fewer pointers that need memory.

There is also a price. When a member comes into a leaf, the bytes behind it must move. This can be up to 4 KB. But it is one block, and moving one block is quick.

## internals: Rules in the code

This part is for people who like to read code. You don't need it for the questions.

- Members with the same score are sorted by their bytes. This is true in both structures.
- `zslRandomLevel()` throws dice for the height of a node. Each higher level has a chance of 1 in 4, and 32 levels are the limit.
- In the tree, `child_count[i]` is the number of members below child `i`. Every new member adds 1 on the whole way up.
- `zbtScoreMerge()` joins a leaf with its neighbour when many members are gone.
- An address inside the tree is good only until the next change. The number `member_revision` helps to notice this mistake.

## check: Check yourself

:::quiz
? OBJECT ENCODING says skiplist for a set with 5,000 members. What do you know?
- [ ] The set is damaged
- [x] The server is older than 8.12
- [ ] The scores are too long
> Redis 8.12 stores big sorted sets only as trees.
? In a skip list, you pass links with the numbers 5, 2 and 1 until you are at a member. What does ZRANK say?
- [ ] 8
- [x] 7
- [ ] 3
> The numbers add up to place 8. ZRANK begins to count at 0, so it says 7.
? Why is reading 100 neighbours quicker in the tree?
- [x] They lie side by side, in one or a few blocks
- [ ] The tree is sorted, and the skip list is not
- [ ] The tree uses more threads
> Both are sorted. But in the skip list, every step is a jump to another place in the memory.
:::

## challenge: A rank by hand

:::challenge btree-rank-sum

## next: The small form

Before a sorted set becomes a tree, it is a listpack. The next lesson reads how Redis changes such a small block of bytes.

## refs
- src: t_zset.c zslInsertNode | A new node in the skip list
- src: zset_btree.c zbtScoreInsert | The way to the leaf
- src: zset_btree.c zbtScoreInsertAt | Into the leaf, or divide it
- src: zset_btree.c zbtScoreRank | Adding on the way up
- src: zset_btree.c zbtreeUpdateScore | A new score, at the same place if possible
- src: t_zset.c zsetConvertAndExpand | From one form to another
- doc: https://redis.io/docs/latest/develop/data-types/sorted-sets/ | Sorted sets
- doc: https://redis.io/docs/latest/commands/object-encoding/ | The names of the encodings
