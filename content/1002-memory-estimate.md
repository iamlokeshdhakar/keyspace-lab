---
title: How much memory will your data need?
minutes: 11
summary: You can estimate the memory of a server before you build anything. Count the bytes of one typical key, multiply, and add room for the rest. If the result is too big, there is a good trick. Put many small facts into one hash, because then they share one name, one header and one block.
versions: The numbers are for Redis 8.12 on 64-bit Linux. Since Redis 8.4, lists, hashes and other types keep track of their size all the time. Older versions looked at a few values and estimated the rest.
objectives:
- Estimate the memory for a large number of keys
- Ask Redis for the size of a key
- Save memory by putting small facts together
concepts:
- Overhead
- Block of memory
- Hash
- Snapshot
---
## problem: How big must the server be?

The team from the last lesson wants to store 100 million sessions. Each value has 10 bytes. They ordered a server with 2 GB, and it was much too small.

They don't want to guess again. How much memory do they need?

## concept: One key first, then multiply

An estimate has four steps:

1. Take one typical key. Use real names and values, not the shortest ones.
2. Count the bytes, and round up to the next block size.
3. Add its place in the tables, and multiply by the number of keys.
4. Add free room for everything that isn't a key.

It is like planning food for a party. You think about what one guest eats, multiply, and buy a little more.

## example: The 100 million sessions

The last lesson showed the parts of a key. Now we add them up for the sessions. The name is `session:` plus 16 letters, so 24 bytes. The value has 10 bytes. Each key has a TTL.

| Part | Bytes |
|---|---|
| Object header | 16 |
| Time of expiry | 8 |
| Notes | 1 |
| Name: 24 + 2 | 26 |
| Value: 10 + 4 | 14 |
| **Together** | **65** |
| The block that Redis gets | 80 |
| Places in two tables | about 30 |
| **One session** | **about 110** |

So 10 bytes of data need about 110 bytes of memory. 100 million sessions need about 11 GB, and not 1 GB. The places in the two tables would be 16 bytes, but they need about 30. Some places are always empty, and keys that share a place need a link.

A real server needs even more: memory for connected clients and [[replicas|replica]], and free memory for the moment when it saves a [[snapshot]]. You will learn about these in later modules.

:::note source
A short value shares a block of up to 64 bytes with its key. Here the block needs 65. That is no mistake: Redis leaves out the 8 bytes for the TTL when it decides this.
:::

## visual: Ten keys or one hash

:::lab memory

1. Press "Delete all keys", and then "Save 10 facts as 10 keys". Remember "Memory in total".
2. Press "Delete all keys" again, and then "Save 10 facts as one hash". How much is saved?
3. Look at the table at the bottom. How many blocks does the hash have?

:::reveal What you should see
1. Ten keys need 528 bytes.
2. One hash needs 144 bytes. That saves almost three quarters.
3. Two: one for the key with its header, and one for all ten facts together. The ten keys had ten blocks, each with its own header and name.
:::

## application: Three ways to need less

1. **Put small facts about one thing into one [[hash]].** This helps most. The hash must stay small, so that Redis can [pack it into one block](/learn/hashes-small).
2. **Use shorter key names.** `app:production:session:` is 23 bytes, and you pay for it in every key.
3. **Don't store what nobody reads.**

Test your estimate with real data before you order a server. Save 10,000 typical keys on an empty Redis, and compare `used_memory` before and after.

## example: Ask Redis for the size of a key

You can check your calculation with the command `MEMORY USAGE`. Here three facts about one product are three keys:

```redis
SET shop:item:1:name Lamp
SET shop:item:1:price 20
SET shop:item:1:colour red
MEMORY USAGE shop:item:1:name
```

In the simulated Redis on this site, the answer is `(integer) 48`. The other two keys need 40 and 48 bytes, so together they need 136. The key with the number 20 needs less than you may expect: a whole number is kept inside the description and needs no bytes of its own.

Now the same facts as one hash. `HSET` saves several fields at once, and `DEL` deletes the old keys:

```redis
HSET item:1 name Lamp price 20 colour red
DEL shop:item:1:name shop:item:1:price shop:item:1:colour
MEMORY USAGE item:1
```

The answer is `(integer) 80`. That saves 56 of 136 bytes. The more facts you put together, the more you save.

The number is for one key. For the whole server there is `INFO memory`, and [a later lesson](/learn/memory-info) reads it.

:::note version
On a real Redis 8.12 the answer can be a few bytes smaller. This version counts what the key needs, and not the full size of its block. The places in the tables are never part of the answer.
:::

## check: Check yourself

:::quiz
? One session has 10 bytes of data but needs about 110 bytes. What is the rest?
- [ ] Copies of the value, in case one gets lost
- [x] The name, the header, the empty end of the block and the places in the tables
- [ ] Memory that Redis forgot to give back
> Most of it is overhead that every key needs, however small its value is.
? You have millions of small facts, each in its own key. What saves the most memory?
- [ ] Saving no snapshots
- [x] Putting the facts about one thing into one small hash
- [ ] Making the values one letter shorter
> The facts then share one name, one header and one block.
? What does `MEMORY USAGE` tell you?
- [x] How many bytes one key and its value need
- [ ] How much memory the whole server uses
- [ ] How much memory is still free
> For the whole server there is `INFO memory`.
:::

## challenge: Save half of the memory

:::challenge memory-budget

## next: Why the numbers don't match

You can now calculate what your keys need. But the operating system often says that Redis uses much more than that. The next lesson explains the difference.

## refs
- src: object.c kvobjAllocSize | What MEMORY USAGE counts
- src: object.c memoryCommand | The commands that begin with MEMORY
- doc: https://redis.io/docs/latest/commands/memory-usage/ | MEMORY USAGE
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/ | How to save memory
