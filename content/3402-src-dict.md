---
title: dict and kvstore
minutes: 11
summary: A hash table that grows must move all its entries. Redis does this in small steps, while it works for the clients. You read the function that does one step, and learn why a cluster node has 16,384 tables instead of one.
versions: The kvstore exists since Redis 7.4.
objectives:
- Follow one step of a rehash in the real code
- Say who does these steps
- Explain what the kvstore is good for
concepts:
- Hash table
- Bucket
- Rehash
- Hash slot
- Copy-on-write
---
## problem: The shop can't close for moving

A table with 100 million keys is full. Redis makes a new one, twice as big. Now all entries have to move.

If Redis moved them all at once, no client would get an answer for many seconds. You know this problem from the [lesson about rehashing](/learn/hashes-rehash). Here you see the code that solves it.

## concept: Two shelves

A library gets a bigger shelf, but it can't close. So for some time, both shelves stand side by side. Whenever somebody asks for a book, the librarian also carries one row over to the new shelf. After some weeks, the old one is empty.

In `dict.c`, a [[hash table]] looks like this. The code is shortened:

```c
struct dict {
    dictEntry **ht_table[2];
    unsigned long ht_used[2];
    long rehashidx;
};
```

There are two tables. Most of the time, the second one is empty. The number `rehashidx` says which row moves next. If it is `-1`, nothing moves.

## example: Who carries the rows?

- **Every command** that uses the table does one step.
- **`databasesCron()`** uses quiet moments. It works for up to about 1 ms, some times in every second. So the move also ends on a server without visitors. It does this for the big table with all keys, but not for the table inside a single hash.

During the move, a search may have to look into both tables. New entries go only into the new one. So the old table only gets emptier.

## visual: One step

:::lab source dict-rehash

1. Go through the steps. How much work is one step, at most?
2. What is `empty_visits` for?
3. Bucket 4 moves. Why do its entries land in bucket 4 or 12?

:::reveal What you should see
1. One [[bucket]] with entries, and up to 10 empty ones. So a client never waits long.
2. A table can have thousands of empty buckets in a row. Without this limit, one step could take very long.
3. The new table has 16 buckets, so one more bit of the hash counts. If this bit is 0, the entry stays at 4. If it is 1, the entry goes to 4 + 8 = 12.
:::

## concept: Not while somebody saves

During a snapshot, a child process shares the memory with Redis. Every page that changes must be copied. This is [[copy-on-write]]. Moving entries changes very many pages.

So Redis has three modes:

| Mode | When | What happens |
|---|---|---|
| `ENABLE` | Normally | The table grows when it has as many entries as buckets |
| `AVOID` | While a child process saves | It grows only with four times as many entries as buckets |
| `FORBID` | Inside the child process | It never grows |

## concept: Many tables that look like one

In a cluster, somebody often asks: "Which keys are in slot 500?" With one big table, Redis would have to look at all keys.

So a cluster node has one table for each of the 16,384 [[hash slots|Hash slot]]. The file `kvstore.c` holds them all together. From the outside, they look like one table. A server without a cluster has only one table inside.

One question is hard with so many tables: "Give me any key, by chance." If Redis first took any slot, then keys in small slots would come too often. So the kvstore keeps sums of the sizes in a tree. It finds the table with key number 7,000,000 in 14 steps.

## application: What this means for you

- **`SCAN` can show a key twice.** The table may have grown between two calls. But it never misses a key that was there the whole time. So your program must be able to see a key two times.
- **The beginning of a move needs memory.** For 100 million keys, the new table alone takes about 1 GB. Until the end, both tables exist. Leave room for that.
- **You can watch it:** `DEBUG HTSTATS 0` shows both tables. It needs `enable-debug-command local`, so do this only on a test server.

## performance: What does a search cost?

One calculation for the hash, one jump to the bucket, and usually one or two entries in the chain. It doesn't matter if there are a thousand keys or a hundred million.

Redis saves memory here, too. If a key is alone in its bucket, there is no extra entry. The bucket points directly to the key. That saves 16 bytes for each such key.

## internals: More in the code

This part is for people who like to read code. You don't need it for the questions.

- `dictExpandIfNeeded()` decides if the table must grow, and `dictShrinkIfNeeded()` decides if it should shrink.
- `updateDictResizePolicy()` in `server.c` chooses one of the three modes.
- `dictScan()` counts through the buckets in a strange order, with the bits turned around. Its long comment explains why. This is how `SCAN` misses nothing when the table grows.
- `kvstoreFindDictIndexByKeyIndex()` finds the table for a key number, with the tree of sums. This kind of tree is called a Fenwick tree.

## check: Check yourself

:::quiz
? A table has 1,024 buckets and 2,000 entries. A snapshot is running. Does the table grow now?
- [ ] Yes, because it has more entries than buckets
- [x] No, only from 4,096 entries on
- [ ] It gets smaller
> While a child process saves, Redis waits for four entries per bucket.
? Why does a cluster node have one table for each slot?
- [x] So that it finds all keys of one slot quickly
- [ ] So that it can use more threads
- [ ] So that it needs less memory
> To move a slot, Redis needs exactly its keys, and no others.
? SCAN gives your program the same key twice. What is wrong?
- [ ] The server is damaged
- [x] Nothing. The table may have grown between two calls
- [ ] You have used the wrong cursor
> SCAN promises that it misses nothing. It doesn't promise that it shows everything only once.
:::

## challenge: Where does it move?

:::challenge next-bucket

## next: Keeping things in order

A hash table has no order. The next lesson reads the two structures that sorted sets use for this.

## refs
- src: dict.c dictRehash | One step
- src: dict.c dictExpandIfNeeded | When a move begins
- src: dict.c dictScan | The strange order, with a long comment
- src: server.c updateDictResizePolicy | The three modes
- src: kvstore.c kvstoreScan | SCAN over many tables
- src: kvstore.c kvstoreFindDictIndexByKeyIndex | The tree of sums
- doc: https://redis.io/docs/latest/commands/scan/ | What SCAN promises
