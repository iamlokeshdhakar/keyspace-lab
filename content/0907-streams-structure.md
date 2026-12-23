---
title: "Inside a stream: blocks, deleting and trimming"
minutes: 11
summary: Redis packs the entries of a stream into blocks of memory. It writes the field names only once for each block. If you delete an entry, Redis only marks it. The memory is free again when the whole block is empty. So shorten a stream at its old end, and let Redis remove whole blocks.
versions: Since Redis 8.2, XDELEX can delete entries that consumer groups still need. Since 8.6, XADD can recognise an entry that is sent twice.
objectives:
- Explain why field names cost almost nothing
- Say what happens to the memory when you delete an entry
- Shorten a stream with MAXLEN and ~
concepts:
- Stream
- Entry ID
- Listpack
- Block of memory
- Trim
---
## problem: Deleted, but still there

A stream has a million entries. You delete every second one with `XDEL`. Then you look at the memory: it is almost the same as before.

Did Redis forget something? No. To understand it, you have to look at how a stream is stored.

## concept: Blocks with one heading

Think of a table on paper. The names of the columns are at the top of each page, and not in every line.

Redis stores a stream in the same way. It packs entries into a [[listpack]], one [[block of memory]] with everything side by side. At its beginning are the field names of the first entry. All other entries with the same fields store only their values.

```text
start of the block:   fields  who, dir
entry  +0             ana, in
entry  +1000          bo, in
entry  +1001          ana, out
```

The IDs are short too. Each entry stores only the difference to the first ID of the block.

A block has room for up to 100 entries or 4,096 bytes. Then Redis starts a new one. To find an ID, Redis has a small index of the blocks. It goes to the right block and then reads from its beginning.

**So always use the same fields in the same order.** An entry with other fields has to store its own names.

## visual: Look into the blocks

In the lab, a block is full after 6 entries.

:::lab stream nodes

1. Press "Add one (XADD)", and then "Add one with other fields". Compare the bytes of the two entries.
2. Press "Add five". What happens when the first block is full?
3. Press "Delete it (XDEL)". Look at "Bytes in the blocks" before and after.

:::reveal What you should see
1. 13 bytes against 39 bytes. The second entry has to store its own field names.
2. A second block begins. It has its own start with the field names.
3. The bytes stay the same. The entry is only marked as deleted, and you still see it in the picture.
:::

## concept: Why XDEL only marks

If Redis removed an entry from the middle of a block, it would have to move everything behind it. So `XDEL` only changes a mark at the entry. Readers don't see the entry any more, but its bytes stay.

When the last entry of a block is deleted, Redis frees the whole block at once.

**An example.** A stream has 1,000 blocks with 100 entries each. You delete 99 entries in every block. Now 99% of the entries are gone. But no block is empty, so nearly all the memory is still in use.

## example: Shorten it at the old end

Most programs don't delete single entries. They keep the newest ones and let the old ones go:

```redis
XTRIM readings MAXLEN 1000
XTRIM readings MAXLEN ~ 1000
```

- **Without `~`** exactly the newest 1,000 stay. If this limit is in the middle of a block, Redis has to mark the entries there one by one.
- **With `~`** Redis removes only whole blocks. A few more than 1,000 may stay, at most about one block. In return, it is less work, and all of it frees memory.

`MINID` shortens by age: `XTRIM readings MINID ~ 1760000000000` removes entries older than this time.

You can put the same words into `XADD`, as in the last lesson. Then the stream never gets too long, and no single command has much to do.

## visual: About or exactly?

Here a block is full after 4 entries. The number of entries to keep is 6.

:::lab stream trim

1. Press "Add five" twice. Now there are 13 entries in 4 blocks.
2. Press "Shorten the stream (XTRIM)" with "About (~)". How many entries are left?
3. Press "Reset" and "Add five" twice. Choose "Exactly (=)" and shorten again. What is different?

:::reveal What you should see
1. 4 + 4 + 4 + 1.
2. 9. Redis removed the first block. Without the second one, only 5 would be left, and that is too few.
3. 6 entries are left. But 3 deleted ones are still in memory, in the first block of the picture.
:::

## performance: Very small streams

The newest block gets 4 KB of memory at once, so that there is room for more entries. For one big stream that is nothing. But if you have a million streams with three entries each, that is about 4 GB. Use lists or hashes for such small things.

## internals: The index of the blocks

This part is for people who like to read code. You don't need it for the questions.

- The index is a radix tree. Its keys are the first IDs of the blocks. IDs from the same time begin with the same bytes, and the tree stores such a common beginning only once.
- `streamAppendItem()` compares the fields of a new entry with the start of the block, the so-called master entry.
- `streamIteratorRemoveEntry()` sets the mark for `XDEL`. It frees the block when no entry is left.
- `streamTrim()` does the work of `XTRIM`. With `~`, one call removes at most 100 times the entries of one block, normally 10,000.

## check: Check yourself

:::quiz
? All your entries have the fields temp and hum. How often does Redis store these names?
- [ ] In every entry
- [x] Once for each block
- [ ] Once for the whole stream
> The names are at the start of each block. The entries store only their values.
? You delete every second entry of a long stream. What happens to the memory?
- [ ] Half of it is free
- [x] Almost nothing, because no block is empty
- [ ] It is free after the next XADD
> XDEL only marks an entry. Redis frees a block when all its entries are deleted.
? What does the `~` in `MAXLEN ~ 1000` allow?
- [ ] Redis may remove some of the newest 1,000
- [x] Redis may keep a few more than 1,000
- [ ] Redis may do it later
> It removes only whole blocks, so up to about one block more can stay.
:::

## challenge: Shorten it the cheap way

:::challenge stream-trim

## next: Documents with parts

A stream stores small events. The next type stores a whole document, and you can change a single value deep inside it.

## refs
- src: t_stream.c streamAppendItem | Adds an entry, with or without its field names
- src: t_stream.c streamIteratorRemoveEntry | Marks an entry as deleted
- src: t_stream.c streamTrim | XTRIM and MAXLEN
- src: redis.conf stream-node-max-entries | 100 entries for each block
- src: redis.conf stream-node-max-bytes | 4,096 bytes for each block
- doc: https://redis.io/docs/latest/develop/data-types/streams/ | Streams
- doc: https://redis.io/docs/latest/commands/xtrim/ | XTRIM
- doc: https://redis.io/docs/latest/commands/xdel/ | XDEL
