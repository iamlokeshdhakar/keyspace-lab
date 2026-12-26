---
title: "How Redis stores text: SDS"
minutes: 14
summary: Redis stores a text as a small header, followed by the bytes of the text. The header says how long the text is and how much room its block of memory has. So Redis knows the length at once, and it can often make a text longer without asking for new memory.
objectives:
- Name the parts of a text in the memory of Redis
- Say when APPEND needs a new block of memory, and when it doesn't
- Explain why Redis asks for more memory than it needs right now
concepts:
- String
- Byte
- Block of memory
- Header
- SDS
- Free room
- Zero byte
---
## problem: The simple way to store a text is not enough

Redis is written in the programming language C. In C, a text is usually stored as its bytes with a [[zero byte]] at the end. The word `Code` looks like this:

```text
C  o  d  e  0
```

This is simple, but it has three problems for Redis:

- **The length is not written anywhere.** To find it, a program has to count from the first letter to the zero byte. For a text of 5 MB, that means five million steps.
- **A text can't contain a zero byte.** Most pictures contain zero bytes. A program would think that the picture ends at the first one.
- **Nobody knows whether there is room to add something.** The program has to remember that somewhere else.

## concept: A header in front of the text

Redis uses its own form of text. It is called **SDS**, which stands for Simple Dynamic String. An SDS is one block of [[memory]] with three parts:

1. **A header.** It holds two numbers and a note. The first number is the length: how many bytes the text has now. The second number is the room: how many bytes fit into this block. The note says which kind of header it is.
2. **The bytes of the text.** They can have any value, also zero.
3. **A zero byte at the end.** Older functions of the C language need it.

Here is the text `Ada` in a block with room for 12 bytes. Each box is one byte:

```text
| 3 | 12 | type | A | d | a | 0 |   |   |   |   |   |   |   |   |   |
 length room      the text   end   free room: 12 - 3 = 9 bytes
```

The command `STRLEN name` gives you the length of a text. Redis only reads the first number of the header. So the answer takes the same time for 5 bytes and for 5 MB.

## example: What happens when a text grows

`APPEND` adds text to the end of a value:

```redis
SET greeting "Hello"
APPEND greeting ", Ana"
GET greeting
```

`APPEND` answers `(integer) 10`, the new length. `GET` answers `"Hello, Ana"`.

Before Redis adds the new bytes, it looks at the free room:

- **There is enough free room.** Redis writes the new bytes there and changes the length. No new memory is needed. This is quick.
- **There is not enough free room.** Redis asks for a bigger block. It asks for **twice the new length**, so that there is room for the next `APPEND` too.

**An example with numbers.** A text has 60 bytes, and its block is full. You add 10 bytes.

1. The new length is 60 + 10 = 70 bytes.
2. Redis asks for double: room for 140 bytes.
3. Memory is given out in blocks of fixed sizes. The 140 bytes, 3 for the header and 1 for the end of the text make 144 bytes. The next larger size is 160, and it leaves room for 156 bytes of text. Redis writes 156 into the header, so it can use all of the block.
4. Now 156 - 70 = 86 bytes are free. When you add 5 more bytes, they fit, and Redis needs no new block.

Doubling stops at 1 MB. If the new length is 1 MB or more, Redis asks for only 1 MB extra.

## visual: Watch a text grow

In this lab each box is one byte of memory. The key `name` holds `Ada`. The field "Text to add" already contains ` Lovelace`, which has 9 bytes with its space.

:::lab string sds

1. Look at the picture. How many blocks of memory are there?
2. Press "Add it at the end (APPEND)" once. What happened to the value? Look at "Free room for more text".
3. Press the same button again. Did Redis need a new block?
4. Press it a third time. What is different now?
5. Press "Add one letter, 10 times" four times. Look at the list "How the string has changed". How often did Redis need a new block for these 40 letters?

:::reveal What you should see
1. One. A short value shares a block with its key. [The lesson about the three forms](/learn/strings-encodings) explains when Redis does that.
2. The value moved to a block of its own, because `APPEND` needs a block that can grow. It has 12 bytes now. Redis asked for twice as much room, and the block was a little bigger than that, so 16 bytes are free.
3. No. The 9 new bytes fitted into the free room. Now 7 bytes are free.
4. The 9 new bytes did not fit into 7. Redis asked for a bigger block, with double the new length. Now 30 bytes are used and 30 are free.
5. Once in 40 letters. The first 30 letters fill the free room. The next one needs a new block, and after that there is a lot of room again. The bars show it: the text grows evenly, but the room grows in jumps.
:::

## performance: Why doubling is a good idea

To get a bigger block, Redis may have to copy the whole text. So a new block for every `APPEND` would be slow.

**An example with numbers.** You build a text of 1,000 letters and add one letter at a time.

| Redis asks for | Bytes copied in total, at most |
|---|---|
| Exactly what it needs, every time | About 500,000 |
| Double the length when the block is full | Less than 2,000 |

One `APPEND` can be slow, but most of them are very quick. On average, the work for one short `APPEND` stays the same, however long the text is. In the documentation this is written as "[[O(1)]] amortized". "Amortized" means: on average, over many commands.

The price is memory. Right after a doubling, about half of the block is empty. If you use `APPEND` on a key once and never again, the free room stays there. When you save the whole value again with `SET`, Redis makes a new block that fits.

## application: Three things to remember

- **`APPEND` is quick, but it can waste memory.** That is fine for a text that keeps growing. For a list of events, a [[stream]] is a better choice.
- **`SETRANGE` can create a very big value.** It writes a text at a position that you choose. `SETRANGE key 10000000 x` stores one letter, but Redis needs about 10 MB, because it fills everything before the letter with zero bytes.
- **Lengths are counted in bytes, not in letters.** An English letter is one byte. `é` is two bytes, so `STRLEN` answers 2.

## internals: Five sizes of header

This part is for people who like to read code. You don't need it for the questions.

In a short text, a long header would be a waste. So the file `sds.h` has five kinds of header. Redis takes the smallest one that fits.

| Name | Size of the header | Used for lengths |
|---|---|---|
| `sdshdr5` | 1 byte | Up to 31 bytes. It can't note the free room |
| `sdshdr8` | 3 bytes | Up to 252 bytes |
| `sdshdr16` | 5 bytes | Up to 65,530 bytes |
| `sdshdr32` | 9 bytes | Up to about 4 GB |
| `sdshdr64` | 17 bytes | Longer than that |

The code never keeps the address of the header. It keeps the address of the first letter. Functions of the C language can therefore use an SDS like a normal text. When Redis needs the header, it steps back. The byte directly before the text says which kind of header it is.

This is the code that decides how much memory to ask for. It is in the function `_sdsMakeRoomFor()`:

```c
if (avail >= addlen) return s;       /* enough free room: nothing to do */
newlen = len + addlen;               /* the new length */
if (newlen < SDS_MAX_PREALLOC)       /* less than 1 MB */
    newlen *= 2;                     /* ask for double */
else
    newlen += SDS_MAX_PREALLOC;      /* ask for 1 MB extra */
```

:::note source
A comment in `sds.h` says that `sdshdr5` is never used. That is no longer true. Short keys, for example, have this header. Redis doesn't use it for a text that is about to grow, because it can't note the free room.
:::

## check: Check yourself

:::quiz
? A text has 60 bytes. Its block has room for 124 bytes. You add 50 bytes with APPEND. What does Redis do?
- [x] It writes the new bytes into the free room. It needs no new block
- [ ] It asks for a new block with room for 220 bytes
- [ ] It asks for a new block that is 1 MB bigger
> 124 - 60 = 64 bytes are free, and 50 bytes fit. Redis only has to write them and change the length.
? Why does STRLEN take the same time for 5 bytes and for 5 MB?
- [ ] The client remembers the length
- [x] The length is written in the header, so Redis doesn't have to count
- [ ] Redis counts only a small part of the text and guesses the rest
> Redis reads one number. It doesn't look at the text at all.
? A block is full, and you add a few bytes. Why does Redis ask for twice the new length?
- [ ] Because it also keeps a copy of the old text
- [x] So that the next APPEND commands fit without a new block
- [ ] Because every letter needs two bytes
> Asking for a new block and copying the text takes time. With free room, this happens only now and then.
:::

## challenge: Make the text grow once

:::challenge sds-append

## next: How big is the block?

You know how Redis stores a text: a header with the length and the room, then the bytes. The next lesson looks at the block itself. You will calculate its size, and see how the same text can need twice the memory.

## refs
- src: sds.h sdshdr8 | One of the five headers
- src: sds.c sdsReqType | Chooses the kind of header
- src: sds.c _sdsMakeRoomFor | Decides how much memory to ask for
- src: sds.h SDS_MAX_PREALLOC | The limit of 1 MB
- src: t_string.c appendCommand | APPEND
- doc: https://redis.io/docs/latest/commands/append/ | APPEND
- doc: https://redis.io/docs/latest/develop/data-types/strings/ | Strings
