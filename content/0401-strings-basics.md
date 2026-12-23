---
title: "What a Redis string is, and what you can do with it"
minutes: 13
summary: A string is the simplest value in Redis. It can be a word, a number, a picture or a whole web page. You save it with SET and read it with GET. Other commands change only a part of it or work with several keys at once. Most of them take the same time, however long the string is.
versions: The replies were tried on a Redis 7.0.15 server. Redis 8.4 added more conditions to SET, such as IFEQ, which changes a value only if it still has the content that you expect.
objectives:
- Say what you can save in a string, and what you shouldn't
- Save, read and change strings, also in parts
- Say which string commands take longer when there is more data
concepts:
- String
- Key
- Value
- Byte
- TTL
- O(1)
---
## problem: Four things to remember for a shop

An online shop has to keep four things for a short time:

- the name of a customer: `Ana`
- the number of visitors today: `1842`
- a finished web page, so that it isn't built again for everybody
- a small photo of a product

In many programming languages these are four different types. In Redis they can all be the same type: a string.

## concept: A string is a row of bytes

A Redis [[string]] is a row of [[bytes|byte]]. Redis doesn't ask what the bytes mean. A text, a number, a web page and a photo are all fine. You always get back exactly the bytes that you saved.

One string can have up to 512 MB. That is only the upper limit. Most strings are much smaller, and that is good, as you will see at the end of this lesson.

You save a string with `SET` and read it with `GET`:

```redis
SET customer:7:name Ana
GET customer:7:name
```

The second command answers `"Ana"`. If the key doesn't exist, `GET` answers `(nil)`. If the key holds a list or another type, `GET` answers with an error that starts with `WRONGTYPE`.

`SET` is different. It replaces whatever was there, also a list.

## concept: SET has useful extra words

You can write extra words behind the value. These are the most important ones:

| Extra word | What it means | Good for |
|---|---|---|
| `EX 60` | Delete the key after 60 seconds | Copies that may get old |
| `NX` | Save only if the key doesn't exist yet | "The first one wins" |
| `XX` | Save only if the key exists already | Change, but never create |
| `KEEPTTL` | Keep the old end time | Change a value that has a [[TTL]] |
| `GET` | Answer with the old value | Replace and look, in one step |

**An example.** Two programs want to send the same newsletter. Only one of them may do it. Both send this command, with their own name as the value:

```redis
SET newsletter:monday program-a NX EX 3600
```

The first program gets `OK` and starts. The second one gets `(nil)`, because the key exists now. It knows that somebody else is already working. After an hour the key is gone by itself.

Without `KEEPTTL`, a new `SET` also removes the old end time. Many people forget that.

## example: Work with a part of a string

You don't always need the whole value. Say `word` holds `keyboard`:

| Command | Answer | What it does |
|---|---|---|
| `STRLEN word` | `8` | Gives the length in bytes |
| `GETRANGE word 0 2` | `"key"` | Reads from position 0 to 2. Counting starts at 0 |
| `GETRANGE word -5 -1` | `"board"` | Counts from the end. -1 is the last byte |
| `APPEND word s` | `9` | Adds text at the end and gives the new length |
| `SETRANGE word 0 K` | `9` | Writes over the old bytes from position 0 on |

At the end, `word` holds `Keyboards`.

These commands count bytes, not letters. An English letter needs one byte, but `é` needs two. So `GETRANGE` can cut such a letter in the middle.

## example: Many keys in one command

A page shows the names of three customers. Three `GET` commands mean three trips through the network. `MGET` needs only one:

```redis
MSET customer:1:name Ana customer:2:name Ben
MGET customer:1:name customer:9:name customer:2:name
```

The answer has one line for each key, in the same order:

```text
1) "Ana"
2) (nil)
3) "Ben"
```

Customer 9 doesn't exist, so you see `(nil)` in that place. The other answers are still right.

In a [[cluster]], this works only if all keys of the command belong together. [The lesson about slots](/learn/cluster-slots) shows how to do that.

## visual: Try it yourself

Here is a small server with an empty memory. Type the commands and look at the right side: it shows what Redis did.

:::lab terminal strings

1. Type `SET word keyboard`. Then type `GETRANGE word 0 2` and `GETRANGE word -5 -1`.
2. Type `APPEND word s` and then `STRLEN word`.
3. Type `SET job program-a NX EX 60`. Then type `SET job program-b NX EX 60`. Who has the job now? Check it with `GET job`.
4. Type `SET job program-c` and then `TTL job`. What happened to the 60 seconds?

:::reveal What you should see
1. `"key"` and `"board"`. The value itself doesn't change.
2. Both commands answer 9.
3. Program A. The second `SET` answers `(nil)` and changes nothing.
4. `TTL` answers -1, which means "no end time". A plain `SET` removes the old end time. With `KEEPTTL` it would still be there.
:::

## performance: Which commands take longer with more data

[[O(1)]] means that the work stays the same, however much data there is. O(N) means that twice the data is twice the work.

| Command | What it does | Work |
|---|---|---|
| `GET`, `SET` | Reads or saves a value | O(1) |
| `STRLEN` | Gives the length | O(1) |
| `INCR`, `DECR` | Adds or subtracts 1 | O(1) |
| `APPEND` | Adds text at the end | O(1) on average |
| `GETRANGE` | Reads a part of a text | O(N), N is the number of bytes that you read |
| `MGET`, `MSET` | Reads or saves several keys | O(N), N is the number of keys |

The table counts only the work of finding the value. A value of 50 MB still has to go through the network, and Redis has to copy it. `GET` finds it at once, but sending it takes long. So "O(1)" doesn't mean "always quick".

## application: When a string is the right choice

A string is a good choice when you read and write the value as a whole: a name, a counter, a finished page, a small picture.

Another type is better in these cases:

- **You often change one part of many.** A customer has a name, a city and an email. As one long text, you would have to read and write everything to change the city. A [[hash]] can change one field.
- **You keep a list of things.** Use a [[list]] or a [[set]], not a text with commas.
- **The value is very big.** Keep videos and big files in a file store, and save only their address in Redis. As a rule, try to stay below 100 KB for values that you read often.

## check: Check yourself

:::quiz
? Can you save a photo in a Redis string?
- [ ] No, strings can only hold letters and numbers
- [x] Yes, a string can hold any bytes
- [ ] Only if it is smaller than 1 KB
> Redis doesn't look at the meaning of the bytes. The limit is 512 MB, although small values are better.
? The key job exists. What does SET job b NX do?
- [ ] It replaces the value with b
- [x] Nothing. It answers (nil)
- [ ] It adds b at the end
> NX means: only if the key doesn't exist yet.
? GET is O(1). Why can GET still take long for a value of 50 MB?
- [ ] Because Redis has to search for the key longer
- [ ] Because Redis counts the bytes first
- [x] Because all the bytes have to be sent through the network
> Finding the value takes the same time for every size. Sending it doesn't.
:::

## challenge: Work with words

:::challenge first-strings

## next: Inside a string

You can use strings now. The next lesson opens one of them and shows how Redis stores a text in memory.

## refs
- src: t_string.c setGenericCommand | SET with its extra words
- src: t_string.c getCommand | GET
- src: t_string.c getrangeCommand | GETRANGE
- src: t_string.c setrangeCommand | SETRANGE
- doc: https://redis.io/docs/latest/develop/data-types/strings/ | Strings
- doc: https://redis.io/docs/latest/commands/set/ | SET and all its options
- doc: https://redis.io/docs/latest/commands/getrange/ | GETRANGE
- doc: https://redis.io/docs/latest/commands/mget/ | MGET
