---
title: Your first ten commands
minutes: 13
summary: With ten commands you can save a value, read it, give it an end time, check it and delete it. You also learn to read the answers of Redis. The two answers that people mix up most often are "there is no such key" and "this key has no end time".
objectives:
- Save, read and delete a key
- Give a key an end time, and change its value without losing that time
- Read the answers of Redis, and tell "nothing there" from an error
concepts:
- Command
- Key
- Value
- Reply
- nil
- TTL
- Client library
---
## problem: What do programs do with a key?

Think of a website that remembers who is logged in. When Ana logs in, the site saves her name under a key. At every click it reads the key. After an hour without a click, the key should disappear. When Ana logs out, the site deletes it at once.

At each click the site gives the key a new hour with `EXPIRE`, so the time starts again.

Most programs use Redis like this: save, read, give an end time, check, delete. Ten commands are enough for all of that.

Your program will use a [[client library]] later. The library sends exactly these commands, so what you learn here works in every programming language.

## concept: The ten commands

A command is one word, followed by the details, with spaces between them. The first detail is usually the key. Capital letters don't matter for the command: `GET` and `get` are the same. They do matter for the key: `user:1` and `User:1` are two keys.

| Command | What it does | Example |
|---|---|---|
| `SET` | Saves a value under a key. An older value is replaced | `SET city Pune` |
| `GET` | Reads the value | `GET city` |
| `EXISTS` | Says how many of the keys you name exist | `EXISTS city` |
| `TYPE` | Says what kind of value it is, for example `string` or `list` | `TYPE city` |
| `EXPIRE` | Gives a key an end time, in seconds from now | `EXPIRE city 60` |
| `TTL` | Says how many seconds the key still has | `TTL city` |
| `PERSIST` | Takes the end time away, so that the key stays | `PERSIST city` |
| `DEL` | Deletes a key | `DEL city` |
| `UNLINK` | Deletes a key too, but frees the memory of a big value in the background | `UNLINK city` |
| `DBSIZE` | Says how many keys there are | `DBSIZE` |

TTL is short for "time to live". When the time is over, Redis deletes the key by itself.

If a value contains a space, put it in quotes: `SET city "New York"`.

## concept: How to read the answers

| You see | Its name | What it means |
|---|---|---|
| `OK` | Status | It worked |
| `(integer) 1` | Whole number | A number, often "how many" |
| `"Pune"` | Text | The value. The quotes only show where it begins and ends |
| `(nil)` | Null | There is nothing there |
| `(error) WRONGTYPE ...` | Error | Something was wrong with the command |

`(nil)` is not an error. If you `GET` a key that doesn't exist, the answer is `(nil)`. If the key holds a list, `GET` answers with an error. The key exists, but `GET` can only read text and numbers.

`TTL` has two special answers. Learn them well:

| `TTL` answers | It means |
|---|---|
| `(integer) 25` | The key has about 25 seconds left |
| `(integer) -1` | The key exists and has **no end time**. It stays until somebody deletes it |
| `(integer) -2` | There is **no such key** |

## example: A new value without losing the time

You can give the end time together with the value. `EX 120` means "for 120 seconds":

```redis
SET cart:5 full EX 120
TTL cart:5
```

`TTL` answers `(integer) 120`. Now change the value:

```redis
SET cart:5 empty
TTL cart:5
```

`TTL` answers `(integer) -1`. The normal `SET` has replaced everything, and the end time is gone too. This is a common mistake in real programs: the key now stays forever.

The word `KEEPTTL` at the end prevents it. Do it again from the start:

```redis
SET cart:5 full EX 120
SET cart:5 empty KEEPTTL
TTL cart:5
```

Now the value is `empty`, and `TTL` answers `(integer) 120`, or a little less if you typed slowly.

## experiment: Try them

This terminal is a simulated Redis in your browser. It gives the same answers as a real Redis for the commands of this lesson. Two boxes beside it help you. One says what changed in memory. The other follows the command through the server, from the bytes that arrive to the answer. Some words there are new. You don't need them yet.

:::lab terminal

Type each line and press Enter. Before you press it, say what you think the answer will be.

1. Type `SET user:1 "John"`, then `GET user:1`, then `TYPE user:1`.
2. Type `EXPIRE user:1 30`, then `TTL user:1`. Press "Skip 10 seconds" and type `TTL user:1` again.
3. Type `SET user:1 "Jane"`, then `TTL user:1`. What happened to the end time?
4. Type `EXISTS user:1 user:2 user:1`. Only one of the two keys exists, so why is the answer 2?
5. Type `SET user:2 "Ben" EX 60`. Press "Skip an hour", then type `GET user:2`.
6. Type `DEL user:1`, then `TTL user:1`.

:::reveal What you should see
1. `OK`, then `"John"`, then `string`.
2. `(integer) 1` means that the key got an end time. `TTL` first answers 30 and then 20, or a second less.
3. `-1`. The normal `SET` removed the end time.
4. You named `user:1` twice, so Redis counted it twice.
5. `(nil)`. The 60 seconds are over, so the key is gone.
6. `(integer) 1` means that one key was deleted. After that, `TTL` answers `-2`: there is no such key.
:::

## internals: What happens inside

- `SET` replaces any older value, whatever kind it was. It also removes the end time, unless you add `KEEPTTL`.
- `EXPIRE` doesn't start a countdown. Redis saves the moment when the key ends. If it is 14:05:00 and you say 30 seconds, Redis saves 14:05:30. Later it compares that moment with the clock.
- `TTL` calculates the difference between that moment and now, and rounds it to whole seconds.
- `DBSIZE` doesn't count the keys one by one. Redis always knows the number, so the answer comes at once even with a hundred million keys. The number can include keys whose time is over but which Redis hasn't deleted yet.
- `INFO` shows numbers that Redis keeps about itself, for example its version. `PING` only asks whether the server answers. Neither of them touches your data.
- `DEL` normally frees the memory on the [[main thread]], and all other clients wait. For a value with millions of parts that takes noticeable time. So use `UNLINK` for big values: a [[background thread]] frees the memory.

## application: Good names for keys

Redis has no tables. The name of the key has to say what is in it. Most people write the kind of thing, then its number, then a detail, with colons between them: `user:42:cart` is the cart of user 42.

Choose names that people can read, but not very long ones. Redis stores the full name with every key, and that needs memory. [A later lesson](/learn/memory-key-cost) shows how much.

**How do you find keys?** There are two commands, and one of them is dangerous:

- `KEYS user:*` lists all keys that start with `user:`. For that, Redis has to look at every key, and all other clients wait. With millions of keys that can take seconds. Never use it on a real server.
- `SCAN 0 MATCH user:* COUNT 100` does the same in small steps. Each answer starts with a number. Use that number in place of the `0` in your next `SCAN`. When the number is 0 again, you have seen everything. Some keys can appear twice.

## check: Check yourself

:::quiz
? TTL session:9 answers -1. What does that tell you?
- [ ] The key doesn't exist
- [x] The key exists, and it has no end time
- [ ] The time of the key was over one second ago
> -1 means "no end time", and -2 means "no such key". If a login key answers -1, a normal SET has probably removed its end time.
? GET cart:7 answers with a WRONGTYPE error. What is certain?
- [ ] The key doesn't exist
- [x] The key exists, and its value isn't a text or a number
- [ ] The value is damaged
> For a key that doesn't exist, the answer would be (nil). TYPE cart:7 tells you what is stored there.
? A key has 40 seconds left. You type SET with a new value and nothing else. How much time does it have now?
- [ ] 40 seconds
- [x] It has no end time any more
- [ ] 0 seconds, so it is deleted
> SET replaces the value and removes the end time. Add KEEPTTL to keep the time, or EX to set a new one.
:::

## challenge: Change a value and keep its time

:::challenge first-session

## next: Settings

You can save, read, check and delete keys. In the next lesson you change how the server itself works, for example how much memory it may use.

## refs
- src: t_string.c setGenericCommand | SET and its options
- src: expire.c expireGenericCommand | EXPIRE and its relatives
- src: expire.c ttlGenericCommand | TTL and its two special answers
- src: lazyfree.c freeObjAsync | What UNLINK does with a big value
- doc: https://redis.io/docs/latest/commands/set/ | SET
- doc: https://redis.io/docs/latest/commands/expire/ | EXPIRE
- doc: https://redis.io/docs/latest/commands/ttl/ | TTL
- doc: https://redis.io/docs/latest/commands/scan/ | SCAN
- doc: https://redis.io/docs/latest/develop/tools/cli/ | redis-cli
