---
title: "Length and room: how much memory a text gets"
minutes: 13
summary: Memory comes in blocks of fixed sizes, so a text often gets a little more than it needs. A text that grows with APPEND gets a lot more, because Redis keeps room for the next time. Saving the value again with SET gives the extra room back. MEMORY USAGE shows you the difference.
versions: The block sizes for texts of 61 bytes and more, and the growth, were checked on a Redis 7.0.15 server. The answers of MEMORY USAGE come from the simulated Redis 8.12 on this site. A real server can answer with slightly different numbers.
objectives:
- Calculate the block that a text needs
- Explain why the same text can need different amounts of memory
- Get unused room back
concepts:
- Block of memory
- Allocator
- Header
- Free room
- SDS
- Byte
---
## problem: The same text, twice the memory

Two programs save the same note of 75 letters. The first one saves it with one `SET`. The second one saves the first 60 letters, and then adds the rest with two `APPEND` commands.

`GET` gives the same answer for both. But `MEMORY USAGE` says 104 bytes for the first note and 184 bytes for the second one. Where do the 80 bytes go?

## concept: Three numbers, not one

For a text with a block of its own, you have to know three numbers:

- **Length:** how many bytes the text has now. This is what `STRLEN` answers.
- **Room:** how many bytes of text fit into the block. It is also called the capacity.
- **Block:** the memory that the text really uses. It contains the header, the room and the zero byte at the end.

The length is never bigger than the room. The difference is the [[free room]].

Think of a notebook. The length is the number of pages with writing. The room is the number of pages in the notebook. And on your shelf, the notebook needs the same place, whether it is full or nearly empty.

## concept: Blocks have fixed sizes

Redis gets its memory from a helper, the [[allocator]]. The helper has blocks of certain sizes only. These are the ones up to 512 bytes, for blocks of more than 64 bytes:

```text
80   96  112  128
160  192  224  256
320  384  448  512
```

After that it goes on in the same way: four sizes, and then the steps are twice as big.

Redis asks for what it needs and gets the next block that is big enough. [The lesson about the memory of a key](/learn/memory-key-cost) uses the same sizes to calculate a whole key.

## example: Calculate a block

You save a text of 100 bytes with `SET`:

1. The header needs 3 bytes. The text needs 100, and the zero byte at the end needs 1.
2. Together that is 104 bytes. This size doesn't exist. The next one is 112.
3. Redis uses the whole block: 112 - 3 - 1 = 108 bytes of room.
4. So 8 bytes are free.

Now the same for 108 bytes: 3 + 108 + 1 = 112. The block is full to the last byte. With one more letter, the text needs a block of 128.

The header has 3 bytes for texts of up to 252 bytes. For longer texts it has 5 bytes, and for very long ones 9. That is little compared with the text itself.

## visual: One byte more

In this lab you choose the length of a text and see its block.

:::lab block

1. Start with 60 bytes. Press "1 byte more". What happens to the block?
2. Press "100". Now press "1 byte more" again and again, until the block changes. At which length does that happen?
3. Press "100" again. Then press "Grown by one byte (APPEND)". How much of the block is text now?
4. Press "1,000,000" and then "2,000,000", still with `APPEND`. Compare the free room.

:::reveal What you should see
1. With 60 bytes, the block has 64 and is full. With 61 bytes, the text gets a block of 80.
2. At 109. A block of 112 has room for exactly 108 bytes of text.
3. Only 45%. Redis asks for twice the length after an `APPEND` that didn't fit. So it gets a block of 224.
4. For 1,000,000 bytes, more than a million bytes are free. For 2,000,000 it is about the same, and not twice as much. From 1 MB on, Redis doesn't double any more. It asks for 1 MB extra.
:::

## example: Watch the note of 75 letters

Here is the second program from the beginning, step by step:

| Command | Length | Room | Block |
|---|---|---|---|
| `SET` with 60 letters | 60 | 60 | 64 |
| `APPEND` with 10 letters | 70 | 156 | 160 |
| `APPEND` with 5 letters | 75 | 156 | 160 |
| `SET` with all 75 letters | 75 | 76 | 80 |

The first `APPEND` doesn't fit, so Redis asks for twice the new length and gets the block of 160. The second one fits and changes only the length. Up to here, 81 bytes are free.

The last line shows the way back. `SET` saves a completely new value, and it gets a block that fits. The old block goes back to the allocator.

## concept: When does Redis give memory back?

| What you do | What happens to the block |
|---|---|
| You wait | Nothing. Free room stays as long as the value stays |
| You use `APPEND` once more | It uses the free room first |
| You save the whole value again with `SET` | The value gets a new block that fits |
| You delete the key, or its time ends | The whole block becomes free |

Redis can't shorten a string in place. No command cuts off its end. If you need a shorter text, read the part that you want and save it again.

"Free" means that Redis can use the block for something else. The operating system doesn't always get it back at once. [The lesson about gaps in memory](/learn/memory-fragmentation) explains why.

## application: What this means for your program

- **Do you save a value once and only read it?** Use `SET`. The text gets a block that fits, and at most about a fifth of it stays empty.
- **Do you add something all the time?** `APPEND` is right, and the free room is useful. It makes most of the commands quick.
- **Did you build a value with `APPEND`, and is it finished now?** Then save it once more: read it with `GET` and write it with `SET`. That can save up to half of its memory. Do this only when nobody else changes the value at the same time.
- **Do you want to know instead of guess?** Compare `STRLEN` with `MEMORY USAGE`. If the second number is about twice the first one, there is a lot of free room.

One key more or less makes no difference. This is worth the work when you have millions of such values, or a few very big ones.

## performance: Big values cost more than memory

When a big text grows and needs a new block, Redis may have to copy it. For a few kilobytes that is nothing. For 100 MB it takes many milliseconds, and nobody else is served in this time.

The same is true when you save or read very big values. So one value of 100 MB is harder for Redis than 1,000 values of 100 KB, although the memory is the same.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `sdsnewlen()` makes a new text. It asks for header + length + 1. Then it learns how big the block really is, and writes the room that this gives into the header.
- `_sdsMakeRoomFor()` makes a text ready to grow. `SDS_MAX_PREALLOC` is the limit of 1 MB.
- `sdsRemoveFreeSpace()` can make the block of a text smaller. Redis uses it only in a few places, for example for big values that arrive in one piece. There is no command for it.
- On other computers, Redis may be built with another allocator. Then the steps are different, but the idea is the same.

## check: Check yourself

:::quiz
? A text has 200 bytes, and its block has room for 442. What does STRLEN answer?
- [x] 200
- [ ] 442
- [ ] 242
> STRLEN gives the length of the text. The free room isn't part of the text.
? You save a text of 100 bytes with SET. Why does it get a block of 112 bytes?
- [ ] Redis always adds 12 bytes
- [x] It needs 104 bytes, and 112 is the next size that exists
- [ ] Redis doubles the length and then rounds it
> 3 bytes for the header, 100 for the text and 1 for the end. Redis doubles only when a text grows.
? A value was built with many APPEND commands and will never change again. How can you get the free room back?
- [ ] Wait until Redis cleans up
- [ ] Send STRLEN
- [x] Save the whole value once more with SET
> SET makes a new value, and its block fits. Waiting changes nothing.
:::

## challenge: Which block?

:::challenge which-block

## next: Short texts need no block of their own

You can calculate the block of a text now. But short texts and whole numbers don't even need one. The next lesson shows the three forms of a string, and how Redis chooses one.

## refs
- src: sds.c _sdsnewlen | A new text and its block
- src: sds.c _sdsMakeRoomFor | Room for a text that grows
- src: sds.h SDS_MAX_PREALLOC | The limit of 1 MB
- src: sds.c sdsRemoveFreeSpace | Makes a block smaller
- doc: https://redis.io/docs/latest/commands/memory-usage/ | MEMORY USAGE
- doc: https://redis.io/docs/latest/commands/append/ | APPEND
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/ | How to save memory
