---
title: Big answers and slow lines
minutes: 9
summary: A network can only carry a certain number of bytes in a second. On a line with 1 Gbit/s, about 125 answers of 1 MB fill it completely. Fetch only the part you need, cut big answers into pieces, and remember that Redis builds the whole answer in memory first.
versions: The same in every version.
objectives:
- Calculate how long an answer needs on the line
- Notice that the network is full, and not Redis
- Fetch a big value in small pieces
concepts:
- Bandwidth
- Latency
- Output buffer
---
## problem: Redis is bored, but everything is slow

A web page got slower and slower. The team looked at Redis: the processor was at 15 percent, and no command was slow. But an answer needed 40 ms instead of 1.

They found the reason in the network. For each visitor, the page fetched one value of 2 MB: the whole product list. At 60 visitors in a second, the line was full.

## concept: Short way or wide road?

Two things decide how fast an answer arrives.

- **[[Latency]]** is how long the way takes. Think of the distance between two towns.
- **[[Bandwidth]]** is how much fits on the line at once. Think of how many lanes the road has.

For a small answer only the distance counts. For a big one the road matters more: a thousand trucks need a wide road, even if the next town is close.

Network people count in bits, and 1 byte has 8 bits. A line with 1 Gbit/s carries at most 125 MB in a second. A line with 10 Gbit/s carries 1,250 MB.

## example: From 1 KB to 10 MB

The way to Redis and back takes 0.5 ms, and the line has 1 Gbit/s. These numbers are calculated:

| Size of the answer | Sending the bytes | Together | How many fit in a second |
|---|---|---|---|
| 1 KB | 0.008 ms | 0.51 ms | 125,000 |
| 100 KB | 0.8 ms | 1.3 ms | 1,250 |
| 1 MB | 8 ms | 8.5 ms | 125 |
| 10 MB | 80 ms | 80.5 ms | 12 |

Up to about 10 KB, the size hardly matters. After that, the bytes need more time than the way.

And a measurement: on one computer, without any network, one client got 30,700 answers of 100 bytes in a second. With 1 MB it was 2,470. So big values also cost time in Redis and in your program, because the bytes have to be copied. (Redis 7.0.15, `GET`, `redis-benchmark`, 4 cores.)

## visual: Fill the line

:::lab network size

1. Choose 10 KB, then 100 KB, and compare the two bars.
2. Choose 1 MB. How full is the network with only 100 answers in a second?
3. Move "Answers in a second" to 200.
4. Choose 10 Gbit/s.

:::reveal What you should see
1. With 10 KB the way needs more time. With 100 KB sending the bytes does.
2. 80%. That is a lot for only 100 commands in a second.
3. It doesn't fit any more. The answers wait in the memory of Redis.
4. There is room again, only 16%. But an answer of 1 MB still costs your program time and memory.
:::

## concept: Redis builds the whole answer first

`HGETALL` on a hash with a million fields doesn't stream field by field. Redis runs the whole command, and puts all fields into the [[output buffer]]. Only then does it start to send.

This hurts in three places:

- **All other clients wait** while Redis runs the long command.
- **The memory grows** by the size of the answer, for each client that asks.
- **Your program** has to hold the whole answer too.

The answer to all three is the same: ask for less.

## application: Ask for less

| Instead of | Better |
|---|---|
| `GET` for one big JSON, to read two fields | Keep the fields in a hash, and use `HMGET` for two of them |
| `HGETALL` on a big hash | `HSCAN` with `COUNT 100`, again and again |
| `SMEMBERS` on a big set | `SSCAN`, or `SISMEMBER` if you only have one question |
| `LRANGE list 0 -1` | `LRANGE list 0 49`, page by page |
| `KEYS *` | `SCAN` |

- **Compress big texts.** JSON often becomes five to ten times smaller. Your program does the work, and Redis only sees the bytes.
- **Look at the numbers.** `INFO stats` shows `instantaneous_output_kbps`. This is how many kilobytes Redis sends in a second. Multiply by 8 to compare it with your line.

:::note trap
Cloud servers often have a limit for the network that depends on their size. A small server may have much less than 1 Gbit/s over a longer time. Look it up before you calculate.
:::

## internals: No copy for big values

This part is for people who like to read code. You don't need it for the questions.

`addReplyBulk()` in `networking.c` puts a value into the answer. Normally it copies the value into a buffer of 16 KB that each client has. If that is full, `_addReplyProtoToList()` adds more blocks to a list.

A long text isn't copied. From 16 KB on, `tryAvoidBulkStrCopyToReply()` only writes down where the text is, and Redis sends it from there. With [[I/O threads]] this begins at 64 KB, and with seven or more of them it is done for every text that has a block of its own.

`writeToClient()` sends at most 64 KB for one client in each turn, `NET_MAX_WRITES_PER_EVENT`. Then the next client gets its turn. So one huge answer doesn't stop the sending of all the others. But running the command did.

## check: Check yourself

:::quiz
? The line has 1 Gbit/s. About how many answers of 1 MB fit in a second?
- [ ] 1,000
- [x] 125
- [ ] 12,500
> 1 Gbit/s is 125 MB in a second, because a byte has 8 bits.
? An answer has 100 bytes and needs 0.5 ms. Would a line with ten times the bandwidth help?
- [ ] Yes, it would be ten times as fast
- [x] No, nearly all the time is the way there and back
- [ ] Only with a pipeline
> For small answers the distance counts. A wider road doesn't make the way shorter.
? You need two fields from a hash with 50,000 fields. What do you send?
- [ ] HGETALL
- [ ] HSCAN
- [x] HMGET with the two names
> Redis then sends only two values, and it doesn't have to go through the whole hash.
:::

## challenge: How full is the line?

:::challenge line-full

## next: Who keeps the answers that wait?

When a client reads slowly, its answers wait inside Redis. The next lesson shows how much memory that can cost, and when Redis closes the connection.

## refs
- src: networking.c addReplyBulk | Puts a value into the answer
- src: networking.c writeToClient | Sends a part, then lets the next client go
- src: server.h NET_MAX_WRITES_PER_EVENT | 64 KB in one turn
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/latency/ | Finding out why Redis is slow
- doc: https://redis.io/docs/latest/commands/hscan/ | HSCAN
