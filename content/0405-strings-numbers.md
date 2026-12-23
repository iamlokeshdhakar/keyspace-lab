---
title: "Whole numbers: INCR, DECR and the form int"
minutes: 13
summary: INCR adds 1 to a number and DECR subtracts 1. Each does it in one step, so no count is lost, even with thousands of clients. Redis can keep a whole number inside the description of the key, where it needs no memory of its own. A number with a decimal point is stored as a text.
versions: The replies were tried on a Redis 7.0.15 server. INCREX, which can count and respect a limit in one step, is new in Redis 8.8.
objectives:
- Count up and down with INCR, DECR, INCRBY and DECRBY
- Say which values Redis can store as a whole number
- Work with prices and stock without mistakes
concepts:
- Whole number
- int
- Atomic
- Object header
- Overflow
- Race condition
---
## problem: Two customers, one lamp

A shop has 3 lamps. The program sells one like this:

1. It reads the number: `GET stock:lamp` answers 3.
2. It calculates 3 - 1 = 2.
3. It saves the result: `SET stock:lamp 2`.

Now two customers buy a lamp at the same moment. Both programs read 3, both calculate 2 and both save 2. Two lamps are sold, but the number went down by only 1. This is called a [[race condition]]: the result depends on who is a little faster.

## concept: Let Redis do the calculation

Redis can calculate by itself. The program doesn't read the number first:

```redis
SET stock:lamp 3
DECR stock:lamp
DECR stock:lamp
```

The answers are `OK`, `(integer) 2` and `(integer) 1`. `DECR` reads the number, subtracts 1 and saves it, and no other command can run in between. Such a step is called [[atomic]]. So both customers are counted, and each program gets its own answer.

There are five commands for this:

| Command | What it does |
|---|---|
| `INCR key` | Adds 1 |
| `DECR key` | Subtracts 1 |
| `INCRBY key 5` | Adds 5 |
| `DECRBY key 5` | Subtracts 5 |
| `INCRBYFLOAT key 0.5` | Adds a number with a decimal point |

If the key doesn't exist, Redis starts with 0. So the first `INCR` answers 1, and the first `DECR` answers -1. You don't have to create a counter first.

## example: Don't sell more than you have

`DECR` doesn't stop at 0. After the third lamp, the next `DECR` answers `(integer) -1`. The program must look at the answer:

- **0 or more:** the customer gets a lamp.
- **Less than 0:** there is none left. The program adds 1 again with `INCR` and says "sold out".

This is safe, because every program gets a different answer. Only for a short moment the number is below 0. So a page that shows the stock should treat numbers below 0 as 0.

From Redis 8.8, one command can do it alone. It subtracts 1, but never goes below 0:

```redis
INCREX stock:lamp BYINT -1 LBOUND 0
```

The answer has two numbers: the new value, and how much was really added. If the second number is 0, nothing was sold. The simulated server on this site doesn't know `INCREX` yet.

## concept: Where Redis keeps a whole number

For every key, Redis has a short description, the [[object header]]. Its last 8 bytes normally say where in memory the value is. But a [[whole number]] fits into 8 bytes itself. So Redis writes the number there, and the value needs no memory of its own. This form is called [[int]].

That has two good effects:

- **It is small.** The number 5 and the number 1,000,000,000 need the same memory: none in addition to the key.
- **It is quick.** `INCR` changes the 8 bytes where they are. Redis doesn't need a new block, and it doesn't have to turn a text into a number first.

You can check the form with `OBJECT ENCODING stock:lamp`. The answer is `"int"`.

## example: Is it a whole number?

`GET` must always give you back exactly what you saved. So Redis uses the form int only if it can write the number again in precisely the same way:

| You save | Form | Why |
|---|---|---|
| `42` | int | A whole number |
| `-5` | int | Numbers below 0 are fine |
| `007` | text | From the number 7, Redis couldn't know the two zeros |
| `+5` | text | The plus sign would be lost |
| `5.0` | text | It has a decimal point |
| `9223372036854775808` | text | It is too big for 8 bytes |

What happens with `INCR` on such a text? Redis answers `ERR value is not an integer or out of range`, and the value stays as it is. An integer is a whole number.

## experiment: Count by hand

:::lab string counters

1. Press "Add 1 (INCR)" and then "Subtract 1 (DECR)". Look at "Encoding (how it is stored)" and at "Blocks of memory".
2. Press "Delete the key (DEL)", then "Subtract 1 (DECR)". What is the value of a counter that didn't exist?
3. Press "A word", then "Add 1 (INCR)". Do the same with "A number with a zero in front".
4. Press "The largest whole number", then "Add 1 (INCR)". Is the old value still there?
5. Press "A decimal number", then "Add 0.1 (INCRBYFLOAT)". Look at the encoding.

:::reveal What you should see
1. The counter goes from 41 to 42 and back. The encoding is int all the time, and there is only one block: the one with the key.
2. The answer is -1. Redis starts at 0 when the key doesn't exist.
3. An error both times: `ERR value is not an integer or out of range`. `ten` is a word, and `007` is stored as a text.
4. An error: `ERR increment or decrement would overflow`. The old value doesn't change.
5. 3.0 becomes 3.1. The encoding is embstr, a short text, because an int can't have a decimal point.
:::

## concept: How far can Redis count?

The largest number for `INCR` is 9223372036854775807, and the smallest for `DECR` is -9223372036854775808. A number beyond that doesn't fit into 8 bytes. This is called an **overflow**. Some programs then go on with a wrong number. Redis answers with an error and keeps the old value.

You will probably never reach this limit. With a million counts per second it would take almost 300,000 years.

## application: Prices and other numbers

**Prices.** Save money as a whole number of the smallest unit. For 19.99 euros, save `1999` cents. Then `INCRBY` is always exact. With `INCRBYFLOAT`, and in most programming languages, numbers with a decimal point can be off by a tiny amount. For money you don't want that.

**Numbers for orders.** `INCR order:next` gives every program a new number, and no number is given out twice. But there can be gaps: if a program crashes after `INCR`, its number is never used.

**Very many counts.** One counter is one key, and one server runs all commands for it. That is enough for most websites. The next lesson shows what you can do if it isn't.

## internals: What INCR does in the source code

This part is for people who like to read code. You don't need it for the questions.

- When you use `SET`, `tryObjectEncodingEx()` looks at the value. If it has at most 20 characters and `string2l()` can read it as a whole number, the value gets the form int.
- `incrDecrCommand()` in `t_string.c` does the work for `INCR`, `DECR`, `INCRBY` and `DECRBY`. It checks for an overflow **before** it adds.
- If the value is an int already, the function writes the new number into the object header. Otherwise it creates a new value with the form int.
- `INCRBYFLOAT` works with a text. It reads the digits, adds and saves the result as a text again. The result could be rounded differently on another computer. So Redis sends its [[replicas|replica]] the result, as a `SET`, and not the calculation.

## check: Check yourself

:::quiz
? The key x holds 5. Two clients send INCR x at the same moment. Which answers do they get?
- [ ] Both get 6
- [x] One gets 6 and the other gets 7
- [ ] One gets 6 and the other gets an error
> Redis runs the two commands one after the other, so both are counted.
? How much extra memory does the value 1000000000 need, compared with the value 5?
- [x] None. Both fit into the object header
- [ ] 9 bytes, one for each additional digit
- [ ] A second block of memory
> An int always uses the same 8 bytes in the object header.
? How should you save a price of 19.99?
- [ ] As 19.99, and add with INCRBYFLOAT
- [x] As 1999 cents, and add with INCRBY
- [ ] As two keys, one for 19 and one for 99
> Whole numbers are always exact. Numbers with a decimal point can be off by a tiny amount.
:::

## challenge: What does INCR answer?

:::challenge incr-answers

## next: Counters that end

You can count safely now. But many counters should start again after some time, for example every minute. The next lesson shows how to give a counter an end without a dangerous gap.

## refs
- src: t_string.c incrDecrCommand | INCR, DECR, INCRBY and DECRBY
- src: object.c tryObjectEncodingEx | Tries to store a value as a number
- src: t_string.c incrbyfloatCommand | Sends the result to the replicas, not the addition
- doc: https://redis.io/docs/latest/commands/incr/ | INCR
- doc: https://redis.io/docs/latest/commands/decr/ | DECR
- doc: https://redis.io/docs/latest/commands/incrbyfloat/ | INCRBYFLOAT
- doc: https://redis.io/docs/latest/commands/increx/ | INCREX, new in Redis 8.8
