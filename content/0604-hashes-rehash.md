---
title: How the hash table grows
minutes: 13
summary: When a hash table has as many entries as buckets, Redis makes a second table with twice as many buckets. It moves the entries in small steps, a little with every command. So no client has to wait until everything has moved.
objectives:
- Explain how a table doubles without making clients wait
- Say where Redis reads and writes while the entries move
- Say why Redis avoids this work while it saves a snapshot
concepts:
- Rehash
- Bucket
- Load factor
- Main thread
- Snapshot
- Child process
---
## problem: A million fields have to move

The hash `prices` has 1,048,576 fields, and its table has exactly as many buckets. Now you add one more field. Redis needs a bigger table, and the fields have to move into it.

Moving a million fields can take a large part of a second. Redis runs all commands on one thread. If it did this work in one go, all clients would have to wait. How can Redis avoid that?

## concept: How the table grows in small steps

You know the load factor: the number of entries divided by the number of buckets. When it is already 1 and you add a field, Redis makes a second table with **twice as many buckets**. Then the entries have to move from the old table to the new one. This is called a **rehash**.

Why can't they keep their bucket number? Because the division changes. Say that two fields have the numbers 13 and 21:

| Number | With 8 buckets | With 16 buckets |
|---|---|---|
| 13 | rest 5 | rest 13 |
| 21 | rest 5 | rest 5 |

In the small table, both share bucket 5. In the big table each has its own bucket. The chain has become shorter.

## concept: A little work with every command

Redis doesn't move everything at once. For a while it uses both tables:

- **A little work with every command.** Each time you add, read or delete a field in this hash, Redis also moves one bucket. Nobody notices such a small step.
- **New fields go only into the new table.** So the old table can only get emptier.
- **A read may have to look in both tables.** First Redis looks in the old one, and then in the new one. If the bucket of the old table has already moved, Redis looks only in the new table.

When the old table is empty, Redis deletes it. The rehash is finished.

## visual: Watch the entries move

The lab starts with 8 fields in 8 buckets. Normally a hash becomes a hash table only after 512 fields. This lab uses a lower limit, so that the table is small enough to draw.

:::lab hash rehash

1. Look at the table. Which bucket has the longest chain?
2. Press "Save the field (HSET)" once. This is the ninth field. Where is it stored?
3. Press "Read a field that isn't there". In which tables did Redis look?
4. Press "Read the first field" until "Move to another table" says "not running". How many times did you have to press?
5. How long is the longest chain now?

:::reveal What you should see
1. Bucket 1. Three fields share it.
2. A second table with 16 buckets appears, and the new field is stored there. The marked row in the old table is the next one to move.
3. In both. The field could be in the old table or in the new one, so Redis has to check both before it can say "no". This command also moved bucket 0.
4. Four times. Each command moved one bucket and passed over empty ones. Then the old table was empty, and Redis removed it.
5. Two entries. With more buckets, the chains are shorter.
:::

The table can also get smaller. This happens when you delete fields until there is only one entry for every eight buckets. Redis then makes a smaller table and moves the entries in the same way.

## example: The memory for two tables

Each bucket needs 8 bytes, even when it is empty. While a rehash runs, both tables exist.

**An example with numbers.** A table has 1,024 buckets and 1,024 fields. You add one more.

```text
old table    1,024 buckets
new table    2,048 buckets
together     3,072 buckets × 8 bytes = 24,576 bytes
```

After the rehash only the new table is left, with 2,048 buckets.

## performance: What is still not gradual

**Making the new table happens in one go.** For a hash this is quick. But Redis also stores all your keys in a hash table, the main table. With 64 million keys, the new table has 128 million buckets. That is 1 GB of memory, all at once.

What if this goes over the memory limit, [[maxmemory]]? Then Redis waits for a while and accepts longer chains, up to about 1.6 entries for each bucket. After that it makes the new table anyway. If Redis is allowed to delete keys to make room, many keys can disappear at that moment. So keep some memory free if you have many millions of keys.

**During a snapshot, Redis tries not to move anything.** To save a [[snapshot]], Redis starts a [[child process]]. At first, both processes use the same memory. When the main process changes a piece of memory, the operating system has to copy it first (one [[page]], usually 4 KB). A rehash changes many pages, so many copies would be needed. That costs memory and time. So while a child process is running, Redis waits. It starts a rehash only when there are four entries for each bucket.

## internals: dict.c

This part is for people who like to read code. You don't need it for the questions.

The hash table of Redis is called `dict`. A number called `rehashidx` says which bucket moves next. If it is `-1`, no rehash is running.

- `dictExpandIfNeeded()` decides when the table grows, and `dictShrinkIfNeeded()` decides when it shrinks. Both choose a power of two.
- `dictRehash()` moves the buckets. It is the loop below.
- The main table has extra help. The function `databasesCron()` runs several times a second and moves buckets for up to about a millisecond. So this rehash finishes even if no client sends a command. The tables of single hashes, sets and sorted sets don't have this help. They move only when somebody uses them.

```c
while (n-- && d->ht_used[0] != 0) {                   /* n buckets, here 1 */
    while (d->ht_table[0][d->rehashidx] == NULL) {    /* skip empty buckets */
        d->rehashidx++;
        if (--empty_visits == 0) return 1;            /* but not more than 10 */
    }
    rehashEntriesInBucketAtIndex(d, d->rehashidx);    /* move all its entries */
    d->rehashidx++;
}
```

## check: Check yourself

:::quiz
? A rehash is running. You add a new field. Where does Redis store it?
- [ ] In the old table
- [x] In the new table
- [ ] In the table that has more empty buckets
> If new fields went into the old table, it might never become empty. So Redis writes only to the new one.
? A rehash is running, and you read a field that doesn't exist. Where does Redis look?
- [ ] Only in the new table, because it is bigger
- [x] In the old table first, and then in the new one
- [ ] Nowhere. It answers with an error until the rehash is finished
> The field could be in either of them. Only if its bucket in the old table has already moved, Redis can go directly to the new table.
? Redis is saving a snapshot with a child process. Why does it avoid a rehash now?
- [ ] The child process is using the hash function
- [x] A rehash changes many pages of memory, and each of them would have to be copied first
- [ ] The tables are locked, so nobody can read or write
> Reading and writing still work. Redis only waits with the moving, until there are four entries for each bucket.
:::

## challenge: Count the buckets

:::challenge rehash-buckets

## next: What does all this cost?

You know how a hash table grows in small steps. The next lesson compares the time and the memory of small and big hashes. It also shows how to store a million counters in one tenth of the memory.

## refs
- src: dict.h dict | Two tables, and the number of the next bucket
- src: dict.c dictRehash | Moves n buckets
- src: dict.c dictExpandIfNeeded | Decides when the table grows
- src: dict.c dictShrinkIfNeeded | Decides when it shrinks
- src: dict.c rehashEntriesInBucketAtIndex | Moves all entries of one bucket
- src: server.c databasesCron | Extra help for the main table
- doc: https://redis.io/docs/latest/develop/data-types/hashes/ | Hashes
