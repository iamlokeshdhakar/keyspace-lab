---
title: "Sets of numbers: the intset"
minutes: 11
summary: An intset is a sorted row of whole numbers in one block of memory. All numbers in it have the same size. Because they are sorted, Redis finds one of 512 numbers with at most ten looks. But one big number makes all the others bigger too.
objectives:
- Find a number in a sorted row as Redis does it
- Calculate the size of an intset
- Explain why one big number makes the whole set bigger
concepts:
- Intset
- Whole number
- Binary search
- Byte
- Block of memory
---
## problem: Is 1077 in the set?

The set `followers:ana` holds 512 user numbers. A page wants to know whether user 1077 follows Ana:

```redis
SISMEMBER followers:ana 1077
```

In a packed block, a [[listpack]], Redis would compare up to 512 members, one after the other. A [[hash table]] would be quick, but it needs ten times as much memory. The **intset** is small and still quick. How?

## concept: Open the book in the middle

An intset keeps its numbers sorted. That makes a trick possible.

Think of a phone book. You look for "Miller", so you open the book in the middle. You see "Lopez". "Miller" comes later, so you can forget the first half. Then you open the second half in its middle, and so on.

This is called [[binary search]]. Each look throws away half of what is left:

```text
512 → 256 → 128 → 64 → 32 → 16 → 8 → 4 → 2 → 1
```

So Redis finds one of 512 numbers with at most 10 looks. For 100 numbers, 7 looks are enough.

## visual: Follow the search

The row in the lab holds 10, 20, 30 and so on.

:::lab row-search

1. Read the looks for the number 30. Which number does Redis look at first, and why?
2. Press "One that is missing". It is 75. How does Redis know that it isn't there?
3. Choose "512 numbers". How many looks does 75 need now?
4. Type `9000`. How many looks are needed?
5. Choose "One is 70,000". What happens to the bytes for each number and to the size?

:::reveal What you should see
1. 80, the number in the middle of the row. 30 is smaller, so Redis goes on with the left half.
2. After 4 looks nothing is left between 70 and 80.
3. 9 looks, although the row is more than 30 times as long.
4. None. 9000 is bigger than the last number, so it can't be in the row. Redis compares with both ends first.
5. Each number takes 4 bytes and not 2. The row grows from 1,032 to 2,056 bytes.
:::

## example: How big is an intset?

An intset has a header of 8 bytes. After that come the numbers, and all of them have the same size. There is no space between them, and no length or address is needed. The size depends on the biggest number:

| All numbers are between | Bytes for each number |
|---|---|
| -32,768 and 32,767 | 2 |
| about -2.1 billion and 2.1 billion | 4 |
| Bigger or smaller than that | 8 |

The size is: **8 + number of members × bytes for each number**.

**An example.** A set holds 50 numbers between 1 and 500. Then you add the number 40000.

```text
before:  8 + 50 × 2 = 108 bytes
after:   8 + 51 × 4 = 212 bytes
```

40000 is bigger than 32,767, so it needs 4 bytes. But in an intset all numbers must have the same size. Only then can Redis calculate where the number in the middle is. So the other 50 numbers now take 4 bytes too.

If you remove 40000 again, the other numbers keep their 4 bytes. Redis doesn't make them smaller again.

## performance: Small, but not for everything

Here are 100 numbers between 10,000 and 20,000, stored in each form:

| Form | Memory for the members |
|---|---|
| intset | 208 bytes |
| listpack | about 400 bytes |
| hashtable | about 2,300 bytes |

**Adding has a price.** A new number must go to its right place in the sorted row. So Redis moves all bigger numbers a little to the right. For at most 512 numbers this is quick. In a row with a million numbers, every new small number would move megabytes. That is why there is a limit: `set-max-intset-entries`, normally 512.

## application: Which numbers fit?

Good members for an intset are user numbers, product numbers and the numbers of orders. Three things look like numbers, but Redis stores them as text:

- `007`, because of the zeros in front
- `3.5`, because it is not a whole number
- Very long numbers with 20 digits or more, because they don't fit into 8 bytes

One such member is enough, and the set changes to another form.

## internals: How the row gets wider

This part is for people who like to read code. You don't need it for the questions.

`intsetSearch()` compares with the last and the first number, and then does the binary search.

`intsetUpgradeAndAdd()` changes the size of all numbers. It makes the block bigger and then moves the numbers one by one. It starts with the **last** one. If it started with the first, the wider first number would cover the second one, before Redis has moved it.

```text
2 bytes each:   |1 |5 |9 |
4 bytes each:   |1   |5   |9   |70000|
                 first move 9, then 5, then 1
```

Where does the new number go? It didn't fit in 2 bytes. So it must be bigger than all numbers in the set, or smaller than all of them. That is why Redis can put it at one of the two ends without searching.

## check: Check yourself

:::quiz
? An intset holds 512 numbers. About how many of them does Redis look at to find one?
- [ ] All 512
- [ ] About 256, half of them
- [x] At most 10
> Each look throws away half of the row. After 9 halvings only one number is left.
? A set holds 10 numbers between 1 and 100, as an intset. How big is the block?
- [ ] 10 bytes
- [x] 28 bytes
- [ ] 80 bytes
> The header has 8 bytes, and each number takes 2 bytes: 8 + 10 × 2 = 28.
? You add 70000 to a small set of small numbers and remove it again. What stays different?
- [ ] Nothing, the set is as it was before
- [x] Every number still takes 4 bytes and not 2
- [ ] The set has become a hash table
> Redis makes the numbers wider when it has to. It doesn't make them smaller again.
:::

## challenge: One number too big

:::challenge intset-width

## next: What do two sets have in common?

You know how sets are stored. They become really useful when you combine them, for example to find the friends that two people share. The next lesson shows the three commands for that.

## refs
- src: intset.c intsetSearch | The binary search
- src: intset.c intsetUpgradeAndAdd | Makes all numbers wider
- src: intset.h intset | The header and the row of numbers
- src: redis.conf set-max-intset-entries | The limit of 512 numbers
- doc: https://redis.io/docs/latest/develop/data-types/sets/ | Sets
- doc: https://redis.io/docs/latest/commands/sismember/ | SISMEMBER
