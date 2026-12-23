---
title: "How Redis and its clients talk: RESP"
minutes: 14
summary: Clients and Redis send each other short messages in a format called RESP. Every value in it comes with its length in front, so Redis always knows where a text ends. You never have to write RESP yourself, because your client library does it. But if you can read it, you understand the answers better, and you see why many small commands are slow.
objectives:
- Read a command and an answer in RESP
- Calculate how many bytes a command needs
- Say what the newer version, RESP3, adds
concepts:
- Client library
- Protocol
- RESP
- Byte
- Bulk string
- RESP2
- RESP3
---
## problem: Why learn a format that you never write?

When you use Redis from a program, you call a function such as `client.get("user:1")`. The client library turns this into a message for Redis, and turns the answer back into a value. You never write such a message by hand.

It is still useful to know what it looks like, for three reasons:

- You understand why one library returns pairs of names and values, and another returns one long list.
- You can see why a thousand small commands take much longer than one big one.
- If a connection behaves strangely, you can look at the bytes and find the reason.

## concept: Where does one command end?

Client and server are connected by [[TCP]]. TCP delivers all bytes in the right order, but it doesn't say where a message ends. Say a client sends two commands:

```text
SET user:1 John
GET user:1
```

Redis may first receive `SET user:1 Jo`, and the rest a moment later. Or it may receive both commands at once. So the messages themselves must say where each part ends.

One idea would be a special sign after each part, for example a space. But what if the value itself contains a space? A value may contain any [[byte]], even a whole picture. No sign is safe. So RESP says how long each value is, and the reader counts the bytes.

RESP solves this in another way: **the length comes first**. "Now comes a text of 4 bytes." Redis then takes exactly 4 bytes and doesn't care what is in them. RESP is short for "Redis serialization protocol". To serialize means to write data as a row of bytes.

## example: Read a command in RESP

This is what the client sends for `SET user:1 John`:

```resp
*3\r\n
$3\r\n
SET\r\n
$6\r\n
user:1\r\n
$4\r\n
John\r\n
```

| Sign | What it means |
|---|---|
| `*3` | The command has 3 parts |
| `$3` | The next part has 3 bytes |
| `SET` | The part itself |
| `\r\n` | The end of a line. It stands for two bytes that you normally can't see |

After `SET` come the other two parts in the same way: `$6` and `user:1`, then `$4` and `John`.

**How many bytes is that?** Count each letter, digit and sign as one byte, and `\r\n` as two:

| Line | Bytes |
|---|---|
| `*3` and line end | 2 + 2 = 4 |
| `$3` and line end | 2 + 2 = 4 |
| `SET` and line end | 3 + 2 = 5 |
| `$6` and line end | 2 + 2 = 4 |
| `user:1` and line end | 6 + 2 = 8 |
| `$4` and line end | 2 + 2 = 4 |
| `John` and line end | 4 + 2 = 6 |
| **Together** | **35** |

Only 13 of the 35 bytes are your own words: `SET`, `user:1` and `John`. The other 22 tell Redis how to read them.

## concept: How answers look

The first sign of an answer says what kind of answer it is:

| First sign | Kind | Example | In `redis-cli` you see |
|---|---|---|---|
| `+` | A short status. It is always simple text, so it needs no length | `+OK` | `OK` |
| `-` | An error | `-ERR syntax error` | `(error) ERR syntax error` |
| `:` | A whole number | `:42` | `(integer) 42` |
| `$` | A text, with its length | `$4`, then `John` | `"John"` |
| `*` | A list, with the number of values | `*2`, then two values | `1) "a"` and `2) "b"` |

If a key doesn't exist, the answer is `$-1`. A text can't have a length of -1, so this means "no value". An empty text is something else. It has the length 0, so it is `$0`.

## experiment: See the messages

:::lab resp

1. Press `GET user:1`, then `GET user:99`. The second key doesn't exist. Compare the two answers.
2. Press `INCR visits`, then `INCR user:1`. How does each answer start?
3. Press `SET greeting "olá 👋"`. The text has 5 characters. Which length does the client send?
4. Press `HGETALL cart`. Then switch from RESP2 to RESP3. Which line changes?
5. Do the same with `ZSCORE board ana` and with `GET user:99`.

:::reveal What you should see
1. `$4` and then `John`. For the key that doesn't exist, the answer is only `$-1`.
2. A number starts with `:`, and an error starts with `-`.
3. `$9`. RESP counts bytes and not characters. The letter `á` needs 2 bytes and the hand needs 4.
4. The first line. In RESP2 it is `*4`, a list of 4 values. In RESP3 it is `%2`, which means 2 pairs.
5. The score comes as the text `$4` and `12.5` in RESP2, and as the number `,12.5` in RESP3. "No value" is `$-1` in RESP2 and `_` in RESP3.
:::

## concept: RESP2 and RESP3

There are two versions. **RESP2** is the older one. It knows only the five kinds of answers that you have just seen. So a [[hash]] with the fields `apples` and `pears` arrives as one long list:

```text
apples, 3, pears, 1
```

The client library has to know that `HGETALL` answers with pairs. Otherwise your program gets a list of four values.

**RESP3** is newer and says more clearly what it sends. Each kind has its own sign:

| Sign | Kind |
|---|---|
| `%` | Pairs of names and values |
| `~` | A set, so a group without order |
| `,` | A number that can have a decimal point |
| `#` | True or false |
| `_` | No value |
| `>` | A message that Redis sends without being asked |

The last one is useful when Redis has news for a client. For example, a program can keep its own copy of a value, and Redis can tell it when that value changes.

Every connection starts with RESP2. A client that wants RESP3 sends the command `HELLO 3` first. Redis 8.12 understands both, and your library normally chooses for you.

## performance: Why many small commands are slow

The 22 extra bytes of our example don't matter much. The waiting does. After each command, the client normally waits until the answer is back. That is one [[round trip]] through the network.

**An example with numbers.** Say a round trip takes 0.5 ms. A thousand `SET` commands, one after another, need 1,000 × 0.5 ms = 500 ms. That is half a second, although Redis itself works only for a few milliseconds.

The solution is called [[pipelining]]. The client sends many commands in one go and reads all the answers afterwards. The same thousand commands then need only a few round trips. Most client libraries can do this.

:::note limit
One text can have at most 512 MB. The setting `proto-max-bulk-len` can change that limit.
:::

## internals: How Redis reads a message

When bytes arrive, `readQueryFromClient()` puts them into the [[query buffer]] of this client. Then `processMultibulkBuffer()` takes out as much as it can: the number of parts, a length, the bytes. If something is missing, the function stops and remembers where it was. It goes on when more bytes arrive. So it doesn't matter if a command arrives in pieces.

Redis also understands plain text that a person types into an open connection, for example `PING` and Enter. This is called the inline format. `processInlineBuffer()` reads it. It is good for a quick test, but programs don't use it.

## check: Check yourself

:::quiz
? Why does RESP send $4 before John, and not a special sign after it?
- [ ] Because the message is shorter that way
- [x] Because the value may contain any byte, so no sign would be safe
- [ ] Because TCP needs it
> With the length, Redis knows exactly how many bytes to take. It doesn't have to look at what is in them.
? A client uses RESP2 and gets $-1. What does that mean?
- [ ] The value is an empty text
- [x] There is no value
- [ ] The command failed
> An empty text is $0, and an error starts with a minus sign.
? Your program gets the list apples, 3, pears, 1 for a hash. What is the reason?
- [ ] Redis has mixed up the data
- [x] The connection uses RESP2, which has no sign for pairs
- [ ] The hash has four fields
> In RESP2 a hash arrives as one list: name, value, name, value. In RESP3 the pairs are marked with a percent sign.
:::

## challenge: How long is this message?

:::challenge resp-length

## next: What happens inside the server

You can read what a client and Redis send each other. The next lesson follows one command through the server, step by step, until the answer goes back.

## refs
- src: networking.c readQueryFromClient | Takes the bytes from the connection
- src: networking.c processMultibulkBuffer | Reads a command in RESP
- src: networking.c processInlineBuffer | Reads a command that a person typed
- doc: https://redis.io/docs/latest/develop/reference/protocol-spec/ | The full description of RESP
- doc: https://redis.io/docs/latest/develop/using-commands/pipelining/ | Pipelining
- doc: https://redis.io/docs/latest/commands/hello/ | HELLO
