---
title: The B+ tree of Redis 8.12
minutes: 14
summary: Redis 8.12 keeps large sorted sets in a B+ tree. It puts up to 96 members into one block of memory, in order. Above these blocks are a few others that say where to go, and how many members are below. So Redis finds a member, a position or a range by reading only a handful of blocks.
versions: Only for Redis 8.12 and newer. Up to 8.10, a large sorted set is a skip list with a hash table. This lesson follows the source code of 8.12.2. It was not tried on a real server.
objectives:
- Find a member and its position in a B+ tree by hand
- Explain what happens when a block is full
- Say what the index of names is for
concepts:
- B+ tree
- Sorted set
- Rank
- Block of memory
- Skip list
---
## problem: A million small blocks

In a [[skip list]], each member has a [[block of memory|block of memory]] of its own. In it are the name, the score, and several addresses of other blocks. This has two disadvantages:

- **Memory.** The addresses often need more bytes than the name and the score.
- **Jumps.** To read a hundred players in order, Redis has to go to a hundred different places in memory. Each time, the processor may have to wait.

What if a hundred neighbours stood side by side in one block?

## concept: Books on a shelf

Think of an encyclopedia with many volumes. On the back of each volume you read which words it has: "A to C", "D to F". You take the right volume and open it. You don't look into the others.

A [[B+ tree]] works like this:

- **Leaves** are the volumes. A leaf is one block with up to 96 members and their scores, in order. It has at most 4 KB. Each leaf knows the next one and the one before it.
- **Inner blocks** are the labels on the shelf. For each block below, an inner block stores two numbers: the highest score in it, and how many members are in it. It can have up to 32 blocks below it.
- The **index of names** says for each name in which leaf it is. It is a small table beside the tree.

The tree stays very flat. With two levels of inner blocks, it has room for up to 32 × 32 × 96 = 98,304 members.

## example: Which blocks does Redis read?

| Question | The way |
|---|---|
| `ZSCORE`: the score of ana | Index of names, then one leaf |
| `ZRANGE`: a part of the list | From the top down to one leaf, then along the leaves |
| `ZRANK`: the position of ana | Index of names, one leaf, then **up** to the top |

For a position, Redis adds up numbers, as in the skip list. **An example:**

```text
top block:    60 members | 90 members | 70 members
                 leaf 0      leaf 1       leaf 2
```

`ana` is in leaf 2, and 4 members stand before her in this leaf. To the left of leaf 2 there are 60 + 90 members. So her rank is 4 + 60 + 90 = 154.

## visual: Fill a leaf until it splits

In this lab a leaf has room for only 4 members, so that you see more happen. The tree starts with ten players.

:::lab zset-tree tree

1. Press "Find the position (ZRANK)" for `fay`. Which numbers does Redis add up?
2. Press "Add (ZADD)" for `kai` with 225 points. The right leaf is full. What does Redis do?
3. Press "Read 5 from this place" with the start 4. How many blocks does Redis read?
4. Choose `fay` and press "Remove (ZREM)". What happens to the two leaves?
5. Press "Reset", and then "Add 10 at the end" twice. Do the same with "Add 10 at mixed places". Compare how full the leaves are.

:::reveal What you should see
1. 1 and 4. One player stands before `fay` in the leaf, and the leaf to the left has 4 members. So the answer is 5.
2. It splits the leaf in two. Three members stay, and two move to a new leaf. The block at the top now has four numbers and not three.
3. Three: the block at the top, one leaf, and the next leaf.
4. The members of both leaves now fit into one, so Redis joins them.
5. At the end: 94%. At mixed places: 68%. When the new members always come at the end, Redis doesn't split the last leaf. It leaves it full and starts a new one.
:::

## concept: Why one split is cheap

When a leaf is split, the left half keeps the number of the old leaf. Only the members of the right half are in another leaf now. So Redis has to correct the index of names only for them.

If the block above has more than 32 blocks below it now, it is split in the same way. This happens much less often. If the block at the top is split, the tree gets one more level.

A sorted set with times as scores grows only at the end. Its leaves stay full, except the last one.

## performance: What is better, and what isn't

- **Less memory.** A member in a leaf needs no addresses, only a small number for its place. The scores are packed too: Redis stores one number for the whole leaf, and for each member only the difference to it. No score loses precision.
- **Quicker ranges.** A hundred neighbours are in two or three leaves, side by side.
- **More to move.** When a member is added, Redis has to move others in the leaf a little. But a leaf has at most 4 KB, so this is always a small piece of work.

The last lesson of this module compares the two structures in numbers.

## application: What do you have to do?

Nothing. There is no setting for it, and all commands work as before. After a change to 8.12, look at two things:

- Does a script compare the answer of `OBJECT ENCODING` with `skiplist`? It must also know `btree`.
- Are your names very long? A name with 320 bytes or more gets a block of its own, and you save less. Use a short ID as the member.

## internals: Counting on the way up

This part is for people who like to read code. You don't need it for the questions.

This loop in `zbtScoreRank()` calculates a position. `pos` is the place in the leaf, and the loop adds the members to the left on each level:

```c
unsigned long rank = pos;
while (node->parent) {
    zbtScoreInner *parent = node->parent;
    for (unsigned int i = 0; i < node->parent_index; i++)
        rank += parent->child_count[i];
    node = &parent->n;
}
```

- `zbtreeIteratorSeekRank()` goes the other way, from a position to a member. It subtracts the numbers on the way down.
- `zbtScoreInsertAt()` puts a member into a leaf, and splits it if there is no room.
- `zbtScoreDeleteAt()` removes one. A leaf with 48 members or fewer joins its neighbour, if both fit into one block.

## check: Check yourself

:::quiz
? The block at the top has three leaves with 50, 80 and 60 members. `bo` is in the second leaf, and 7 members stand before him there. What does ZRANK answer?
- [ ] 7
- [x] 57
- [ ] 137
> 50 members are in the leaf to the left, and 7 stand before him in his own leaf: 50 + 7 = 57.
? A leaf is full, and a new member belongs in the middle of it. What does Redis do?
- [ ] It moves one member to the next leaf, and so on until the end
- [x] It splits the leaf in two and tells the block above
- [ ] It changes the whole tree to a bigger one
> All other leaves stay as they are. So even in a very big tree, only a few blocks change.
? You save events with the time as the score. New events always have the highest score. How full are the leaves?
- [ ] About half full, because every leaf is split
- [x] Full, except the last one
- [ ] It depends on the names
> At the end of the tree, Redis starts a new leaf and leaves the old one full.
:::

## challenge: Read the numbers

:::challenge btree-rank

## next: What does it all cost?

You know both structures for large sorted sets. The last lesson of this module puts them side by side and shows which commands are quick, and how much memory a member needs.

## refs
- src: zset_btree.c zbtScoreRank | Counting on the way up
- src: zset_btree.c zbtreeIteratorSeekRank | From a position to a member
- src: zset_btree.c zbtScoreInsertAt | Adds a member, and splits a full leaf
- src: zset_btree.c zbtScoreDeleteAt | Removes a member, and joins two leaves
- src: zset_btree.c ZBT_SCORE_LEAF_MAX | 96 members in a leaf
- src: zset_btree.c ZBT_SCORE_INNER_MAX | 32 blocks below an inner block
- doc: https://redis.io/docs/latest/develop/data-types/sorted-sets/ | Sorted sets
- doc: https://redis.io/docs/latest/commands/zrank/ | ZRANK
