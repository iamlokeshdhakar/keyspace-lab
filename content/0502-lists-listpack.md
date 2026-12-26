---
title: "Small lists: the listpack"
minutes: 15
summary: Redis packs a small list into one block of memory, with all values side by side. This form is called a listpack. It needs very few extra bytes, and small whole numbers take only 2 or 3 bytes each. A listpack must stay small, because Redis has to read it from one end and move bytes when it changes.
objectives:
- Calculate how many bytes a small list needs
- Explain how Redis can read a listpack from both ends
- Say why a listpack must stay small
concepts:
- List
- Block of memory
- Linked list
- Pointer
- Listpack
- Entry
- Back length
---
## problem: Three letters that need 96 bytes

A list keeps values in order. The usual way to build one is a [[linked list]]. Every value gets a small block of memory, called a node. The node holds three addresses: the node before it, the node after it, and the place of the value itself. An address in memory is called a [[pointer]] and needs 8 bytes.

Now calculate a list with the letters `a`, `b` and `c`:

- Three addresses of 8 bytes: 24 bytes for each node.
- A block for the value: at least 8 bytes, even for one letter.
- Together: 32 bytes for each letter, so 96 bytes for the list.

The data itself is only 3 bytes. For a small list, almost all of the memory is used for addresses.

## concept: Put everything side by side

For a small list Redis uses a **listpack**. This is one block of memory. The values lie in it one after another, like words on one line of paper. No addresses are needed, because the next value starts where the last one ends.

```text
| header | entry | entry | entry | end |
| 6 bytes|                       | 1 byte
```

- **The header** has 6 bytes. It says how big the block is and how many values are in it.
- **Each value** is called an **entry**.
- **The end byte** marks the end of the block.

The list `a`, `b`, `c` needs 6 + 3 × 3 + 1 = 16 bytes in this form. With the linked list it was 96.

Each entry has three parts:

1. **Type and length.** Is it a number or a text? How long is it? A small number is stored directly in this part.
2. **The data.**
3. **The back length.** This number says how many bytes parts 1 and 2 have together.

Why does an entry need the back length? Redis can start at the left end, because part 1 of an entry says how long it is. But the command `RPOP` takes a value from the **right** end. So Redis starts at the end byte. Directly before it is the back length of the last entry. Redis steps back by this number and is at the start of the entry.

## example: How many bytes does a list need?

Redis looks at every value. If it is a whole number, Redis stores it as a number. Otherwise Redis stores it as a text. This table shows the size of the whole entry, with its back length:

| Value | Size of the entry | Example |
|---|---|---|
| Whole number from 0 to 127 | 2 bytes | `7` |
| Whole number from -4096 to 4095 | 3 bytes | `300` |
| Whole number from -32768 to 32767 | 4 bytes | `20000` |
| Bigger whole numbers | 5, 6 or 10 bytes | `1000000` needs 5 |
| Text of up to 63 bytes | Its length + 2 bytes | `hello` needs 7 |

If a number fits in two rows, the first one counts. So `7` needs 2 bytes.

**Let us calculate one.** A listpack holds `12`, `3000` and `blue`:

```text
header                          6
12      number from 0 to 127    2
3000    number up to 4095       3
blue    text: 4 letters + 2     6
end byte                        1
                               --
                               18 bytes
```

You send `12` as a text, and you get a text back. Only the form inside Redis is a number.

## visual: Fill a listpack

The list `queue` starts with one value: `7`.

:::lab list listpack

1. Look at the line below the picture. How do the 9 bytes come together?
2. The field "Value" contains `300`. Press "Add at the back (RPUSH)". How many bytes does the new entry need?
3. Type `hello` into "Value" and press "Add at the back (RPUSH)". Calculate the size of the block before you look.
4. Type `007` and add it too. Is it stored as a number or as a text?
5. Look at "Bytes moved by the last command". Now press "Add at the front (LPUSH)" and compare the number.
6. Press "Add 3,000 letters" three times. What happens to the encoding?

:::reveal What you should see
1. Header 6 + entry 2 + end 1 = 9 bytes.
2. 3 bytes, because 300 is bigger than 127.
3. 6 + 2 + 3 + 7 + 1 = 19 bytes.
4. As a text with 3 + 2 = 5 bytes. The number 7 would lose the zeros.
5. At the back only 1 byte moved, the end byte. At the front, 18 bytes had to make room: all the entries and the end byte.
6. After the third press the block would be bigger than 8 KB. So Redis uses several blocks from now on. This form is called a quicklist, and the next lesson explains it.
:::

## performance: Why a listpack must stay small

A listpack saves memory, but it makes Redis do more work:

- **Adding at the front.** All bytes after the new entry have to move to the right. In a block with 100 bytes, nobody notices that. With 10 MB, every `LPUSH` would move 10 MB.
- **Finding a value.** There is no list of positions. Redis starts at one end and goes from entry to entry.

So the work grows with the number of entries: it is [[O(N)]]. For a small block this is still very quick. All the data is in one place, and the processor fetches it in a few steps.

For this reason Redis has limits. For a list, one listpack may have at most 8 KB with the normal settings. If a list gets bigger, Redis changes its form.

## application: Hashes and sets use listpacks too

Redis uses a listpack for small [[hashes|hash]], [[sets|set]] and [[sorted sets|sorted set]] too. A hash with ten fields is a listpack with twenty entries: field, value, field, value.

That is why many small hashes are a good way to save memory. [The lesson about small hashes](/learn/hashes-small) shows how much you can save.

## internals: How the first byte says what follows

This part is for people who like to read code. You don't need it for the questions.

The first byte of an entry says what kind of value follows. A byte has 8 [[bits|bit]], each 0 or 1. The first few bits are a mark for the type. In this table, every `x` is a bit that belongs to the number or to the length.

| First byte | What it means | Whole entry |
|---|---|---|
| `0xxxxxxx` | A number from 0 to 127, in the 7 bits marked `x` | 2 bytes |
| `10xxxxxx` | A text of up to 63 bytes. The `x` bits are its length | length + 2 |
| `110xxxxx` | A number from -4096 to 4095. It uses these 5 bits and the next byte | 3 bytes |
| `1110xxxx` | A text of up to 4095 bytes. The length uses these 4 bits and the next byte | length + 3, or + 4 if it is longer than 125 |
| `11110000` | A longer text. The next 4 bytes are the length | length + 5 + back length |
| `11110001` to `11110100` | A number in the next 2, 3, 4 or 8 bytes | 4, 5, 6 or 10 bytes |

**An example: the number 300.** Written with 13 bits, 300 is `0000100101100`. The first five bits go into the first byte, after the mark `110`. The other eight go into the second byte. The third byte is the back length: 2.

```text
11000001  00101100  00000010
mark+5    8 bits    back length = 2
```

The function `lpEncodeGetType()` in `listpack.c` checks whether a text is a whole number.

:::note version
Before Redis 7.0, Redis used an older form for small hashes, sorted sets and the blocks of a list. It was called ziplist. There, each entry stored the length of the entry before it. If one entry got longer, the next one sometimes had to get longer too, and then the next. In a listpack, each entry describes only itself, so this can't happen.
:::

## check: Check yourself

:::quiz
? Why does every entry in a listpack end with its own length?
- [ ] So that Redis can find damaged data
- [x] So that Redis can read the block from right to left
- [ ] So that Redis can sort the entries
> To take a value from the right end, Redis must know where the last entry starts. The back length says how far to step back.
? You add 100, 200 and 300 to an empty list. How does Redis store them?
- [ ] As three texts of 5 bytes each
- [x] As three numbers of 2, 3 and 3 bytes
- [ ] As three numbers of 10 bytes each
> 100 is between 0 and 127, so it needs 2 bytes. 200 and 300 are bigger and need 3 bytes each.
? Why does Redis not use one listpack for a list with a million values?
- [ ] Because a listpack can only hold numbers
- [x] Because adding at the front would move a lot of bytes every time
- [ ] Because a listpack needs more memory for each value than a linked list
> A listpack is very good for a small list. In a big block, moving and searching take too long.
:::

## challenge: Calculate the size

:::challenge listpack-bytes

## next: What happens to a long list?

You know how Redis packs a small list into one block, and why this block must stay small. But a list can have a million values. The next lesson shows how Redis links many small blocks together.

## refs
- src: listpack.c lpEncodeGetType | Is it a number or a text?
- src: listpack.c lpEncodeBacklenBytes | The size of the back length
- src: listpack.c lpInsert | Adds an entry and moves the bytes after it
- src: listpack.c LP_HDR_SIZE | The header of 6 bytes
- doc: https://github.com/antirez/listpack/blob/master/listpack.md | The description of the format, by the author of Redis
- doc: https://redis.io/docs/latest/develop/data-types/lists/ | Lists
