---
title: quicklist and listpack
minutes: 11
summary: Small hashes, lists, sets and sorted sets are one block of bytes without gaps. You read such a block byte by byte, as a real server gives it to you. Then you see how Redis puts a new entry into it, and how long lists are made of many blocks.
versions: A short list is a single listpack since Redis 7.2.
objectives:
- Read the bytes of a small listpack
- Explain why a listpack must stay short
- Say when a list gets a new node
concepts:
- Listpack
- Entry
- Back length
- Quicklist
- Byte
---
## problem: One wrong byte

In a train, every carriage hangs on the one before. If one connection breaks, all the carriages behind it are lost.

A [[listpack]] is like this. Every [[entry]] begins where the last one ends. If only one length is wrong, everything behind it is nonsense. And yet most small values in Redis are stored in this way. So the code must be very careful.

## example: Read it yourself

We put three values into a list, on a real server of version 7.0.15, and asked for the bytes with `DUMP`:

```text
> RPUSH l 5 1000 redis
(integer) 3
```

This is the listpack inside. It has 19 bytes, written as hexadecimal numbers:

```text
13 00 00 00   03 00   05 01   c3 e8 02   85 72 65 64 69 73 06   ff
```

| Bytes | Meaning |
|---|---|
| `13 00 00 00` | The whole length: 19 |
| `03 00` | Three entries |
| `05 01` | The number 5, and the length of this entry: 1 [[byte]] |
| `c3 e8 02` | The number 1000 in two bytes, and their length: 2 |
| `85 72 65 64 69 73 06` | A text with 5 letters, `redis`, and the length: 6 |
| `ff` | The end |

The last byte of each entry is the [[back length]]. With it, Redis can also walk from the end to the beginning.

## visual: Put a 9 before redis

:::lab source listpack-insert

1. Go through the steps. Which bytes move, and which stay?
2. Does Redis need new memory here?
3. How would the same function delete an entry?

:::reveal What you should see
1. The 8 bytes from `redis` to the end move 2 places to the right. Everything before stays.
2. No. The list needs 21 bytes now, and the piece of memory has 24.
3. It replaces the entry with nothing. So one function can do three jobs.
:::

We tried this on the real server, too. With `RPUSH l 5 1000 9 redis`, the block has 21 bytes. Between `c3 e8 02` and `85` stands now `09 01`: the number 9, and its length.

## concept: A chain of small blocks

If a block had 8 MB, every new entry at the front would move 8 MB. So a long list is a [[quicklist]]: a chain of nodes, and each one holds a listpack of up to 8 KB.

:::lab source quicklist-push

1. Go through the steps. Why doesn't the new value go into the last node?
2. Does it matter if the list has a thousand values or a million?
3. What would happen with a value of 20 KB?

:::reveal What you should see
1. 8,120 + 100 + 8 bytes are more than 8,192.
2. No. Redis looks only at the last node.
3. It gets a node only for itself, without a listpack.
:::

## application: What this means for you

- **Work at the ends of a list.** `LPUSH`, `RPUSH`, `LPOP` and `RPOP` touch one node only.
- **`LINDEX` in the middle is slower.** Redis jumps over whole nodes, because it knows how many values each one has. Then it walks through one block.
- **Small values save memory.** Every value has only about 2 bytes extra. A node costs 40 bytes, but hundreds of values share it.
- **The limits are settings,** for example `hash-max-listpack-entries`. Don't make them very big. Then Redis has to move and read long blocks.

## performance: Why 8 KB?

Moving 8 KB in one piece takes much less than a microsecond. So nobody notices it. With 8 MB, it would take about a thousand times longer, at every push to the front.

## internals: How the code protects itself

This part is for people who like to read code. You don't need it for the questions.

- `lpSafeToAdd()` refuses to make a listpack bigger than 1 GB. Otherwise its length could be too big for its 4 bytes.
- `lpValidateIntegrity()` checks a block that comes from outside, for example with `RESTORE`. The setting `sanitize-dump-payload` says how exactly. The default is `no`: Redis then checks only a few things, and not every entry.
- When a node in the middle is full, `_quicklistSplitNode()` divides it. Then `_quicklistMergeNodes()` tries to join small neighbours.
- Every function that changes a listpack can give back a new address. All old addresses into the block are then wrong.

:::note trap
Don't let people that you don't trust use `RESTORE`. It takes bytes from a client and makes a value out of them. `RESTORE` belongs to the group `@dangerous`, so the rule `-@dangerous` closes it.
:::

## check: Check yourself

:::quiz
? What do the bytes 05 01 mean in a listpack?
- [x] The number 5, in an entry of 1 byte
- [ ] A text with 5 letters
- [ ] 5 entries
> A first byte below 128 is a small number. The second byte is the length for walking back.
? Why must a listpack stay short?
- [ ] It can hold only numbers
- [x] A new entry moves all bytes behind it
- [ ] Redis reads it from the disk
> With a short block, moving is quick. With a very long one, all clients would wait.
? The last node of a list is full. RPUSH adds a value. What happens?
- [ ] Redis moves all values
- [ ] The last node gets twice as big
- [x] Redis makes a new node at the end
> The old nodes don't change. So it doesn't matter how long the list is.
:::

## challenge: Read the bytes

:::challenge listpack-bytes

## next: Keys that must go

You have seen how values are built. The next module shows the parts that delete, save and copy them. It begins with deleting.

## refs
- src: listpack.c lpInsert | Put in, replace, delete
- src: listpack.c lpEncodeBacklen | The length for walking back
- src: listpack.c lpValidateIntegrity | Blocks from outside
- src: quicklist.c quicklistPushTail | This node or a new one
- src: quicklist.c _quicklistMergeNodes | Joins small neighbours
- src: redis.conf sanitize-dump-payload | How exactly Redis checks
- doc: https://redis.io/docs/latest/develop/data-types/lists/ | Lists
