---
title: "Bitfields: many small counters in one key"
minutes: 9
summary: BITFIELD treats a string as a row of small numbers. You choose how many bits each number gets. That saves a lot of memory when you have many small counters. You also choose what happens when a counter gets too big.
objectives:
- Read and change small counters with BITFIELD
- Say which numbers fit into 8 bits
- Choose what happens at the limit
concepts:
- Bitfield
- Bit
- Byte
- Overflow
- Atomic
---
## problem: Four small numbers for each player

A game keeps four numbers for each player: level, lives, keys and coins. All of them are small. None is ever above 255.

You could use four keys. Then every key needs a name and a header, so that Redis stores much more than the numbers. Can four small numbers share one small value?

## concept: A row of small boxes

`BITFIELD` looks at a string as a row of boxes. All boxes have the same size, and each box holds one number.

You choose the size with a short code. `u8` means: a whole number without a minus sign ("unsigned"), in 8 bits. `i8` allows a minus sign.

| Code | Numbers that fit |
|---|---|
| `u4` | 0 to 15 |
| `u8` | 0 to 255 |
| `i8` | -128 to 127 |
| `u16` | 0 to 65,535 |

With `u8`, each number needs exactly one byte. The four numbers of a player need 4 bytes.

## example: Store, add and read

```redis
BITFIELD player:7 SET u8 #0 12 SET u8 #1 3
BITFIELD player:7 INCRBY u8 #1 1
BITFIELD player:7 GET u8 #0 GET u8 #1
```

1. The first command stores 12 in box 0 and 3 in box 1. The `#` means "box number", and counting starts at 0. `SET` answers with the old numbers: `0` and `0`.
2. `INCRBY` adds 1 to box 1. The answer is the new number: `4`. This is [[atomic]], so two servers can count at the same moment.
3. The last command reads both boxes: `12` and `4`.

One command can do several things, and Redis runs them one after the other.

## concept: What if a number gets too big?

Box 0 holds 250, and you add 10. The result is 260. But a `u8` box ends at 255. This is called an [[overflow]]. You decide what happens:

| Word | What Redis does | Result here |
|---|---|---|
| `WRAP` | Starts again at 0. This is the normal behaviour | 4 |
| `SAT` | Stops at the highest number | 255 |
| `FAIL` | Changes nothing and answers `nil` | 250 |

The word comes before the change:

```redis
BITFIELD player:7 OVERFLOW SAT INCRBY u8 #0 250
```

For coins in a game, `SAT` is a good choice: a rich player stays rich. With `WRAP`, the player would suddenly have almost nothing.

## visual: Try the three rules

In the lab, counter 1 holds 250.

:::lab bitmap bitfield

1. Press "Run the command". It adds 10 with `WRAP`. What is in the counter now?
2. Press "Reset", choose "Stop at the limit (SAT)" and run it again.
3. Do the same with "Change nothing (FAIL)". What is the answer?

:::reveal What you should see
1. 4. The counter went from 255 back to 0 and counted on.
2. 255.
3. The answer is `nil`, and the counter still holds 250.
:::

## performance: What you save

Four counters in one bitfield need 4 bytes, plus one name and one header. Four keys need four names and four headers.

You can also put the counters of many players into one key: player 0 gets box 0, player 1 gets box 1, and so on. A million players with one `u8` counter each need 1 MB. As with bitmaps, the largest number decides, so the players need small numbers.

There is a price. A bitfield has no names, so your program must know that box 2 means "keys". If people have to read the data, a [hash](/learn/hashes-basics) is clearer.

## internals: Where the limit is checked

This part is for people who like to read code. You don't need it for the questions.

- `bitfieldGeneric()` first reads the whole command, and then runs each part.
- `checkUnsignedBitfieldOverflow()` tests whether a result fits, and calculates the number for `WRAP` and `SAT`.
- The largest sizes are `i64` and `u63`, because the answers of Redis are whole numbers with a sign in 64 bits.

## check: Check yourself

:::quiz
? Which numbers fit into a `u8` box?
- [ ] 0 to 8
- [x] 0 to 255
- [ ] -128 to 127
> 8 bits have 256 different patterns: 0 to 255. With a minus sign, as `i8`, they are -128 to 127.
? A `u8` counter holds 250. You add 10 with OVERFLOW SAT. What is in it now?
- [ ] 4
- [x] 255
- [ ] 260
> SAT stops at the highest number that fits. WRAP would give 4.
? When is a hash better than a bitfield?
- [x] When people have to read the data, because a hash has names
- [ ] When the numbers are very small
- [ ] When two servers count at the same time
> A bitfield has only box numbers. Both can add to a number in one step.
:::

## challenge: Coins that never fall back

:::challenge bitfield-coins

## next: Count millions, but only roughly

Bitmaps and bitfields need a small number for each user. The next type takes any text and counts how many different ones there were. It forgets the texts at once.

## refs
- src: bitops.c bitfieldGeneric | BITFIELD
- src: bitops.c checkUnsignedBitfieldOverflow | WRAP, SAT and FAIL
- doc: https://redis.io/docs/latest/develop/data-types/strings/bitfields/ | Bitfields
- doc: https://redis.io/docs/latest/commands/bitfield/ | BITFIELD
