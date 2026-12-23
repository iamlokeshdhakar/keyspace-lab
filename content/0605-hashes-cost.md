---
title: "What a hash costs: time and memory"
minutes: 14
summary: Work on one field is quick, even in a hash with a million fields. Reading the whole hash is not. For memory, the form of the hash decides. Many small values in small hashes need about one tenth of the memory of separate keys. In big hashes this advantage is mostly lost.
versions: The times and the first column of the memory table were measured on a Redis 7.0.15 server. The second column and the lab are calculated with the rules of 8.12.
objectives:
- Say which hash commands get slower when the hash gets bigger
- Read a big hash in small pieces with HSCAN
- Store a million counters in a few megabytes
concepts:
- Listpack
- Hash table
- O(1)
- Main thread
- TTL
- Millisecond
---
## problem: One command stops the shop

The hash `prices` has a million fields. Every read of one price takes about 1 µs, a millionth of a second. Then somebody writes a report and sends `HGETALL prices`.

On our test server, Redis worked on this one command for 353 ms. That is more than a third of a second. Redis runs commands one after the other, so all other clients waited. In the same time it could have answered tens of thousands of short commands.

The hash isn't the problem. It is fine to have a million fields. The question is how much of the hash a command touches.

## concept: One field, some fields, all fields

[[O(1)]] means that the work stays about the same, however big the hash is. O(N) means that it grows.

| Command | What it does | Work |
|---|---|---|
| `HGET`, `HSET`, `HDEL`, `HEXISTS`, `HINCRBY` | One field | O(1) in a hash table |
| `HLEN` | Counts the fields | O(1), because Redis stores this number |
| `HMGET` | Reads some fields | Grows with the number of fields that you name |
| `HGETALL`, `HKEYS`, `HVALS` | Reads all fields | O(N), N is the number of fields in the hash |
| `HSCAN` | Reads the next small part | Little work for each call |

In a small hash, a listpack, even `HGET` has to compare names one by one. But a small hash has at most 512 fields, so this is never much work: about 4.5 µs for the last one of 500 fields.

For small hashes `HGETALL` is fine. With 10 fields it took between 5 and 8 µs.

## example: Read a big hash in pieces

`HSCAN` reads a hash bit by bit. Between two calls, Redis can serve other clients.

```redis
HSCAN prices 0 COUNT 100
```

- `prices` is the key.
- `0` means: start at the beginning.
- `COUNT 100` asks for about 100 fields in this answer. The normal value is 10.

The answer has two parts. First comes a number, the [[cursor]]. Then come the fields with their values.

```text
1) "327680"
2) 1) "user:4711"
   2) "value711"
   ...
```

Send the command again with this number instead of `0`. When Redis answers with the cursor `0`, you have seen everything. One such call took about 0.1 ms, for 100 fields of the million.

Three things to know:

- A field can come twice. Your program must be able to handle that.
- Fields that are added or deleted while you read may be missing from the answers.
- A small hash, a listpack, comes in one answer, whatever `COUNT` says.

The terminal of this site doesn't know `HSCAN`.

## concept: Where the memory goes

You want to count the clicks on a million products. The simple way is one key for each product: `INCR clicks:1234`. But each key needs its own description, its name, and its place in the main table. The counter itself is only one small number.

You can put 500 counters into one hash instead. Then 500 products share one key. Since 500 is below the limit of 512, each hash stays one packed block.

How does your program find the right hash? With a division:

- The whole part of the result is the number of the hash.
- The rest is the field.

**An example.** Product 1234: 1234 ÷ 500 = 2, and the rest is 234. So the counter is the field `234` in the hash `clicks:2`:

```redis
HINCRBY clicks:2 234 1
```

Your program does the division. Redis only sees the finished command.

## visual: Compare four ways

:::lab pack

1. Which way needs the most memory? Which needs the least?
2. Choose "500 in one hash", and then "1,000 in one hash". What is different in the encoding?
3. Set the limit of a small hash to 1,000. What happens to the last bar? And what gets bigger?
4. Type the product number `777` with "500 in one hash". Which command does your program send?

:::reveal What you should see
1. A key for each product needs 43.94 MB. With 100 or 500 in one hash it is less than 5 MB. (Here 1 MB is 1,048,576 bytes.)
2. With 500 the hash is a listpack. With 1,000 it is a hash table, because the limit is 512.
3. It shrinks to 4.93 MB. But now Redis may have to compare up to 1,000 names to find a field.
4. `HINCRBY clicks:1 277 1`, because 777 ÷ 500 = 1, and the rest is 277.
:::

## example: The same test on a real server

We stored a million counters on a Redis 7.0.15 server and looked at its memory before and after.

| Way | Measured on 7.0.15 | Calculated for 8.12 |
|---|---|---|
| A key for each counter | 56.5 million bytes | 46.1 million bytes |
| 100 in one hash | 5.3 million | 5.0 million |
| 500 in one hash | 5.3 million | 5.2 million |
| 1,000 in one hash | 56.3 million | 30.0 million |

The third number in the first column is the good news: one tenth of the memory. The last one is the warning. On 7.0.15, hashes with 1,000 fields saved nothing at all. Redis 8.12 needs less memory for a big hash, but still about six times as much as for small ones.

## performance: What you give up

This trick isn't free of problems:

- **Time limits.** `EXPIRE` works on the whole key, so it would end 500 counters at once. Since Redis 7.4 a single field can have its own [[TTL]]. That needs some extra memory. The last lesson of this module shows it.
- **Making room.** When the memory is full, Redis may delete keys, if you allow it. It deletes whole keys, so 500 counters would be gone together.
- **Your code.** Every program that reads a counter must know the division. The commands are harder to read.
- **Several servers.** In a cluster, a hash is always on one server. Redis can't split it.

So use it for very many very small values, such as counters. For a thousand keys, the simple way is better.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `genericHgetallCommand()` goes through the whole hash and writes each field into the answer.
- `hscanCommand()` calls `scanGenericCommand()`, which also serves `SCAN`, `SSCAN` and `ZSCAN`. For a listpack it returns everything and the cursor 0.
- `dictScan()` goes through the buckets in a special order. So no field that stays in the hash is missed, even if the table grows in between.
- `hashTypeLength()` gives the number of fields for `HLEN`.

## check: Check yourself

:::quiz
? A hash has a million fields. Which command makes the other clients wait the longest?
- [ ] HGET prices lamp
- [x] HVALS prices
- [ ] HLEN prices
> HVALS reads every value. HGET reads one, and HLEN only reads a stored number.
? HSCAN answers with the cursor 0. What does that mean?
- [ ] The hash is empty
- [x] You have reached the end
- [ ] There was an error, and you have to start again
> Any other number means that there is more to read.
? You store a million counters in hashes with 1,000 fields each. The settings are normal. Why do you save much less memory than with 500?
- [ ] Because 1,000 numbers are longer than 500 numbers
- [x] Because the hashes are over the limit of 512 fields, so each is a hash table
- [ ] Because Redis stores a hash with many fields twice
> Only the packed form, the listpack, is really small.
:::

## challenge: Count a click

:::challenge count-click

## next: Names that repeat

You know that small hashes save the most memory. But a million small hashes still store the same field names a million times. The next lesson shows how newer Redis versions store these names only once.

## refs
- src: t_hash.c genericHgetallCommand | HGETALL, HKEYS and HVALS
- src: t_hash.c hscanCommand | HSCAN
- src: db.c scanGenericCommand | All SCAN commands
- src: dict.c dictScan | Goes through a table that may change
- src: t_hash.c hashTypeLength | The number of fields
- doc: https://redis.io/docs/latest/commands/hscan/ | HSCAN
- doc: https://redis.io/docs/latest/commands/hgetall/ | HGETALL
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/memory-optimization/ | How to save memory, with the same trick
