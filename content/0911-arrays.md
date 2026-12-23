---
title: "Arrays: find a value by its position"
minutes: 11
summary: An array stores values at numbered positions, and positions may stay empty. Redis finds a value at any position quickly, also at position 1,000,000. It divides the array into slices of 4,096 positions and stores only the slices that have values.
versions: Arrays are new in Redis 8.8. The documentation still calls them a preview, so details may change.
objectives:
- Store and read values by their position
- Explain what a slice is, and when it is sparse or dense
- Keep the newest values with ARRING
concepts:
- Array
- Slice
- List
- Hash
- Pointer
---
## problem: What was the temperature at second 1,000,000?

A sensor sends a value every second. You want to read the value of a certain second.

- **A [list](/learn/lists-basics)** can find a position only by going through its blocks one after the other. And it can't have gaps. If the sensor was off for a day, you need 86,400 empty values.
- **A [hash](/learn/hashes-basics)** finds the field `1000000` quickly. But it stores every position as a text. And to add up a thousand values, it must send all of them to you.

## concept: A long shelf with numbered places

An [[array]] is like a very long shelf. Each place has a number, beginning with 0. You can put something into place 5 and place 1,000,000, and leave the others empty.

```redis
ARSET temps 0 21.5
ARSET temps 1000000 22.1
ARGET temps 1000000
ARCOUNT temps
ARLEN temps
```

1. `ARSET` stores a value at a position. The positions between them stay empty and cost nothing.
2. `ARGET` reads a position: `22.1`.
3. `ARCOUNT` counts the values: `2`.
4. `ARLEN` is the last position plus 1: `1000001`. So it can be much larger than `ARCOUNT`.

## concept: Slices

Redis doesn't create the whole shelf. It cuts the positions into [[slices|slice]] of 4,096. Only slices with at least one value exist in memory. A small table says where each slice is.

To find position 10,000, Redis calculates: 10,000 ÷ 4,096 is 2, and the rest is 1,808. So the value is in slice 2 at place 1,808. No search is needed.

A slice has one of two forms:

- **Sparse:** a short sorted list of places and values, for up to 10 values.
- **Dense:** a row of places side by side. Each place has 8 bytes, also if it is empty. Redis uses it from 11 values on.

## visual: Watch a slice change

In this lab, a slice has only 256 positions.

:::lab array slices

1. Press "Store a value (ARSET)". Which form does the slice have?
2. Press "Store 16 side by side". What changes?
3. Press "Store 8, each 1,000 apart". How many slices are there now?
4. Press "Delete every second value". What happens to slices without values?

:::reveal What you should see
1. It is sparse, with one value.
2. With the 11th value the slice becomes dense. It gets 16 places, because the values stand side by side.
3. Eight: one dense, and seven sparse ones with one value each.
4. Redis frees them. Four slices are left.
:::

## performance: Side by side is good, every tenth is bad

The memory depends on how the values are spread:

:::lab array memory

1. Stay with "Side by side" and 1,000 values. Compare the three bars.
2. Choose "Every 10th". Why does the array need so much now?
3. Choose "Random, up to 1,000,000". Which one needs the least memory?

:::reveal What you should see
1. The array needs 10 KB. The hash needs about three times as much. A list is the smallest here, about 3.5 KB, but it can't find a position directly.
2. Each slice has many values, so it is dense. But nine of ten places are empty, and each one costs 8 bytes. That makes 100 KB.
3. The array, with about 25 KB. Now each slice has only a few values and is sparse. The list needs almost 2 MB for its empty texts.
:::

## example: Keep the newest values

Often you need only the last values, for example the last 60 readings. `ARRING` does it for you:

```redis
ARRING readings 60 21.5
ARLASTITEMS readings 3
```

`ARRING` puts the value into the next place. After place 59 it goes back to place 0 and replaces the oldest value. So there are never more than 60. `ARLASTITEMS` reads the newest three in the right order.

:::lab array ring

1. Press the first button five times, until all places are full.
2. Press it once more. Which value is gone?

:::reveal What you should see
1. The places 0 to 4 hold t0 to t4.
2. t0 is gone. t5 is in place 0 now, and the last three values are t3, t4, t5.
:::

## application: When to use an array

**Good uses:** readings with one place for each second or minute, the lines of a text file, the newest N values.

- Redis can also calculate for you: `AROP temps 0 3599 SUM` adds up the first hour, and only one number is sent.
- For a line of jobs, use a [list](/learn/lists-basics). For fields with names, use a [hash](/learn/hashes-basics).
- For measured values with a time, look at [time series](/learn/time-series) too. They need much less memory for each value.

## internals: Small values need no extra block

This part is for people who like to read code. You don't need it for the questions.

- `arSet()` finds the slice and stores the value. Whole numbers and texts with up to 7 letters fit directly into the 8 bytes of a place. Longer texts get their own block of memory.
- `arSparsePromote()` changes a slice to the dense form. The number of places is a power of two: 16, 32, 64 and so on.
- `arDenseMaybeDemote()` changes it back when 5 values or fewer are left, and only if it saves enough memory.
- The settings are `array-slice-size`, `array-sparse-kmax` and `array-sparse-kmin`.

## check: Check yourself

:::quiz
? You store a value at position 0 and one at position 500. What does ARLEN answer?
- [ ] 2
- [x] 501
- [ ] 500
> ARLEN is the last position plus 1. ARCOUNT says how many values there are: 2.
? A sparse slice has 10 values. One more arrives. What happens?
- [ ] Redis refuses it
- [x] The slice changes to the dense form
- [ ] The value goes into the next slice
> The sparse form is for up to 10 values.
? You need the sum of 3,600 readings. Why is `AROP ... SUM` better than reading them all?
- [x] Redis sends only one number
- [ ] Redis has saved the sum before
- [ ] Reading them is not possible
> Redis still has to look at each value. But your program gets one number and not 3,600.
:::

## challenge: Sparse or dense?

:::challenge array-slices

## next: Not the same, but similar

So far you had to know the key, the name or the position. The next type finds things that are similar to yours.

## refs
- src: sparsearray.c arSet | Finds the slice and stores the value
- src: sparsearray.c arSparsePromote | From sparse to dense
- src: sparsearray.c arDenseMaybeDemote | From dense to sparse
- src: t_array.c arringCommand | ARRING
- src: t_array.c aropCommand | AROP
- src: redis.conf array-sparse-kmax | Up to 10 values in the sparse form
- doc: https://redis.io/docs/latest/develop/data-types/arrays/ | Arrays
- doc: https://redis.io/docs/latest/commands/arring/ | ARRING
- doc: https://redis.io/docs/latest/commands/arop/ | AROP
