---
title: How much memory one key needs
minutes: 12
summary: A small key needs much more memory than its value. Redis also stores the name of the key, a header that describes it, and a place in a table to find it again. Also, memory comes only in blocks of fixed sizes. This lesson counts the bytes of one key, one by one.
versions: The numbers are for Redis 8.12 on 64-bit Linux. They are the same in 8.8. Before 8.2, each key also needed a table entry of 24 bytes, and its name was in a block of its own.
objectives:
- Name the parts that a single key needs in memory
- Calculate the memory of a small key
- Explain why Redis often gets a bigger block than it asked for
concepts:
- Byte
- Overhead
- Object header
- Block of memory
- Allocator
- Heap
- jemalloc
- Size class
---
## problem: 100 million keys with 10 bytes each

A team wants to store 100 million sessions. Each value has 10 bytes. "That is 1 GB of data," says one of them, and orders a server with 2 GB of memory.

The server is full after about 18 million sessions. That is less than a fifth.

Where did the memory go? To answer this, we look at one single key. The next lesson then comes back to the 100 million.

## concept: What Redis stores for one key

Think of a parcel. The thing that you send is small. But you also need a box, a label with the address, and a line in the book of the post office. Redis needs something similar for each key:

| Part | Bytes | What it is for |
|---|---|---|
| Object header | 16 | Says what kind of value it is and when it was last used |
| Time of expiry | 8 | Only if the key has a TTL |
| One byte of notes | 1 | Small marks about the key |
| Name of the key | length + 2 | 1 byte says how long the name is, then the name, then 1 [[zero byte]] at the end |
| Value | length + 4 | 3 bytes with the length, then the text, then 1 zero byte |
| Place in the main table | 8 or more | The address of the key, so that Redis can find it |
| Place in the table of expiry times | 8 or more | Only if the key has a TTL |

The numbers for the name are right for names of up to 31 bytes. Longer names need 2 bytes more. The numbers for the value are right for short texts. A short value is in the same [[block of memory]] as its key. A longer one gets a block of its own.

Everything in this table that isn't your data is called [[overhead]].

## example: One small key, byte by byte

```redis
SET user:1 hello
```

The name `user:1` has 6 bytes, and the value `hello` has 5:

```text
object header              16
notes                       1
name       6 + 2      =     8
value      5 + 4      =     9
                           --
together                   34 bytes
```

Redis asks for 34 bytes, but it gets 40. "Memory comes in fixed sizes" in this lesson explains why. With the place in the main table (8 bytes), this key needs 48 bytes in total. For a value of 5 bytes!

## concept: Memory comes in fixed sizes

While it runs, a program needs new memory and gives old memory back. The part of its memory where this happens is called the [[heap]]. Redis doesn't manage the heap itself. It asks a part of the program that is called the [[allocator]]. On Linux this is normally [[jemalloc]], which comes with Redis.

The allocator only has blocks of fixed sizes. It works like the boxes at a post office: there is a box for 1 kg and a box for 2 kg. If your things weigh 1.2 kg, you get the box for 2 kg, and a part of it stays empty.

These are the sizes, in bytes:

```text
8  16  24  32  40  48  56  64   (in steps of 8)
80  96  112  128                (in steps of 16)
160  192  224  256              (in steps of 32, and so on)
```

- Redis needs 34 bytes. The next size is 40, so 6 bytes stay empty.
- Redis needs 65 bytes. The next size is 80, so 15 bytes stay empty.

One of these sizes is called a [[size class]].

## visual: See what your key costs

The lab starts with one saved key: `user:1` with the value `John`. The table at the bottom always shows the keys that are saved now. If you type something else, press "Save (SET)" to see the new numbers.

:::lab memory

1. Look at "Your data" and "Memory in total". How big is the difference?
2. Press "Save a value of 100 bytes". What happens to "Blocks of memory"?
3. Type `John` as the value again, tick "Delete it after an hour (TTL)" and press "Save (SET)". Which numbers are higher than at the start?

:::reveal What you should see
1. The data has 10 bytes, and the total is 72. The key needs a block of 40 bytes. The other 32 bytes are the table that finds the keys. It has at least 4 places, and there is only one key to share them.
2. There are two blocks now. The value is too long to share a block with the key, so it gets its own.
3. The key block has 48 bytes and not 40, because the time of expiry needs 8 bytes. There is also a second table of 32 bytes, for the keys with a TTL.
:::

## internals: Where this is in the source code

This part is for people who like to read code.

- `kvobjCreate()` in `object.c` makes the block with the header, the time of expiry and the name of the key.
- `kvobjSet()` decides whether a short value goes into the same block.
- The function `zmalloc()` asks jemalloc for a block and adds its size to `used_memory`. `zfree()` gives it back and takes the size away again.
- The sizes of the blocks come from the settings with which Redis builds jemalloc: from 64 bytes upwards there are four sizes until the size has doubled.

## check: Check yourself

:::quiz
? Redis needs a block of 65 bytes. Why does it get one of 80?
- [ ] Redis adds a header of 15 bytes
- [x] The allocator has only fixed sizes, and 80 is the next one after 64
- [ ] The other 15 bytes are kept for the TTL
> Around there the sizes are 64, 80 and 96. The rest of the block stays empty.
? You save the same key again, now with a TTL. What does Redis need in addition?
- [ ] A second copy of the value
- [x] 8 bytes for the time, and a place in a second table
- [ ] Nothing, because every key has room for a TTL
> Only keys with a TTL pay for it. In the lab, the block got bigger and a second table appeared.
? Why can a short value be in the same block as its key?
- [x] The block is small enough. Longer values get a block of their own
- [ ] Redis always puts keys and values together
- [ ] Because both are numbers
> One block instead of two saves memory and time. This works for blocks of up to 64 bytes.
:::

## challenge: Which block does this key get?

:::challenge key-block

## next: From one key to 100 million

You can now count the bytes of one key. The next lesson uses this to estimate a whole server, and shows how to make the number much smaller.

## refs
- src: object.c kvobjCreate | Header, time of expiry and name of the key
- src: zmalloc.c zmalloc | Asks for a block and counts it
- src: server.c dbDictType | The main table
- src: deps/jemalloc/include/jemalloc/internal/sc.h SC_LG_NGROUP | Four block sizes until the size has doubled
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/ | How to save memory
