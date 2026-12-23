---
title: "Long lists: the quicklist"
minutes: 13
summary: Redis stores a long list as a chain of small blocks. This form is called a quicklist. Adding and taking values at both ends is quick, because only the first or the last block changes. A setting decides how big a block may be, and a list that shrinks a lot becomes a single block again.
versions: From Redis 3.2 to 7.0 every list was a quicklist, even a list with one value. Since Redis 7.2 a small list is only one block (a listpack).
objectives:
- Say when a list becomes a quicklist, and when it changes back
- Understand the setting list-max-listpack-size
- Explain why the ends of a long list stay quick
concepts:
- List
- Listpack
- Linked list
- Quicklist
- Quicklist node
- Queue
---
## problem: One big block is slow, many tiny blocks are wasteful

A shop puts a job into a list for every email that it has to send. At the end of the month the list has a million jobs. How should Redis store such a list?

- **In one big block?** Then a new value at the front has to move all bytes after it. That can be many megabytes, for every single job.
- **Every value in its own block?** Then adding is quick. But as you saw in the last lesson, the addresses then need more memory than the data.

A [[queue]] needs quick changes at both ends, and it should not waste memory.

## concept: A chain of blocks

Redis takes the middle way. A long list is a chain of many small blocks. Each block is a [[listpack]] with some of the values. This form is called a **quicklist**, and each block in it is called a **node**.

```text
front                                        back
[ a  b  c  d ]  ⇄  [ e  f  g  h ]  ⇄  [ i  j ]
    node 1             node 2           node 3
```

Each node knows the node before it and the node after it.

- **Adding or taking a value at one end is quick.** Only the first or the last block changes, and that block is small.
- **Little memory is wasted.** The addresses of a node are shared by all values in it. If 500 values share one node, each value pays only a tiny part.

A small list doesn't need a chain. It is one listpack. When it gets too big for one block, Redis turns it into a quicklist.

## example: How big may a node be?

The setting `list-max-listpack-size` decides that. A setting is a rule that you can change while Redis runs, with the command `CONFIG SET`. This one has two meanings:

```redis
CONFIG SET list-max-listpack-size 128
CONFIG SET list-max-listpack-size -2
```

- **A positive number counts values.** `128` means: at most 128 values in one node. A node also never gets bigger than 8 KB, unless a single value is bigger than that.
- **A negative number chooses a size.** `-1` means 4 KB and `-2` means 8 KB. `-3`, `-4` and `-5` mean 16, 32 and 64 KB. The minus sign is only a code. It says that the number is not a count.

The normal setting is `-2`, so 8 KB for each node. That is good for almost everybody.

**When does a list change its form?** Take the limit 4, as in the lab of this lesson:

- A list with 4 values is one listpack.
- You add a fifth value. That is more than the limit, so the list becomes a quicklist.
- You take values out again. With 4 values it stays a quicklist. With 3 values it stays a quicklist.
- With 2 values it becomes a listpack again. That is half of the limit.

Why does Redis wait until half? Think of a list that always has 4 or 5 values. If Redis changed the form back at 4, it would have to change the form with almost every command. The space between the two limits prevents that.

## experiment: Fill the nodes

In this lab a node may hold only 4 values, so that you can see several nodes. The setting is in the field "Limit of a node (list-max-listpack-size)". The list `queue` starts with `a`, `b` and `c`.

:::lab list quicklist

1. Look at the encoding and the number of nodes.
2. Press "Add six values at once" one time. How are the nine values shared between the nodes?
3. Press "Take from the back (RPOP)" five times. Only one node is left. What is the encoding now?
4. Press the same button two more times and watch the encoding.
5. Choose the limit 2 and press "Add six values at once" again. How many nodes do you get?

:::reveal What you should see
1. The encoding is listpack. Three values fit into one block.
2. The encoding is quicklist. There are three nodes with 4, 4 and 1 values.
3. It is still quicklist. The node holds 4 values, and that is more than half of the limit.
4. With 3 values it is still a quicklist. With 2 values it is a listpack again.
5. Four nodes with 2 values each. Smaller nodes mean more nodes, and more memory for addresses.
:::

## performance: Why the ends stay quick

A command at an end touches only one node, and that node has at most 8 KB. So the work has an upper limit that doesn't depend on the length of the list.

**An example.** You send `LPUSH` to a list with a million short names. Redis opens the first node.

- If there is room, the bytes of this one node move a little to the right. That is at most 8 KB.
- If the node is full, Redis puts a new node in front of it. Then nothing has to move.

In one big block, the same `LPUSH` would move all of the 14 million bytes.

## application: What to do with this knowledge

- **Leave the setting alone.** 8 KB is good for almost every list. The lesson after this one shows with numbers what other sizes change.
- **Many short lists are cheap.** Each one is a single block with a few extra bytes. You don't have to put different things into one big list to save memory.
- **Look when you wonder.** `OBJECT ENCODING queue` tells you whether a list is one listpack or a quicklist.

## internals: The functions in the source code

This part is for people who like to read code. You don't need it for the questions.

- Before every push, `listTypeTryConvertListpack()` checks whether the new values would go over the limit. If so, it puts the listpack into a new quicklist as its first node.
- `listTypeTryConvertQuicklist()` checks the way back. It needs a list with only one node, and it cuts the limit in half first.
- A value that is bigger than the limit of a node gets a node of its own. There it is stored as plain bytes, not as a listpack.
- With the setting `list-compress-depth`, Redis can compress the nodes in the middle of a list, so that they need less memory. The nodes at the ends stay as they are. `1` leaves one node at each end uncompressed. The normal setting is `0`: no compression.

## check: Check yourself

:::quiz
? You use Redis 8.12 with normal settings. A list has one short value. Which form does it have?
- [x] listpack
- [ ] quicklist
- [ ] A linked list with one block for each value
> A small list is one block. Redis changes it to a quicklist when the block would get bigger than 8 KB.
? The limit is 100 values in one node. A quicklist shrinks to 90 values in one node. Why does Redis not change it back to a listpack yet?
- [ ] Because a quicklist never changes back
- [x] Because Redis waits until half of the limit. Otherwise a list near the limit would change its form again and again
- [ ] Because Redis changes the form only when it restarts
> With the limit 100, the list changes back when it has 50 values or fewer.
? A list has a million values. You send one LPUSH. How many bytes can move at most, with normal settings?
- [ ] All bytes of the list
- [x] The bytes of one node, so at most about 8 KB
- [ ] Always none
> Only the first node changes. If it is full, Redis adds a new node, and then nothing has to move.
:::

## challenge: Shrink a list

:::challenge back-to-listpack

## next: What does a list cost?

You know the two forms of a list. The next lesson counts: how many steps does Redis need to reach the middle, and how much memory does the chain of blocks save?

## refs
- src: quicklist.h quicklistNode | One node of a quicklist
- src: quicklist.c quicklistNodeNegFillLimit | The sizes from 4 KB to 64 KB
- src: quicklist.c _quicklistNodeAllowInsert | Does one more value fit?
- src: t_list.c listTypeTryConvertListpack | From one listpack to a quicklist
- src: t_list.c listTypeTryConvertQuicklist | Back to one listpack, at half of the limit
- doc: https://redis.io/docs/latest/develop/data-types/lists/ | Lists
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/ | The setting for the size of a node
