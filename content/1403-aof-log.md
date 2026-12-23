---
title: What does Redis write into the log?
minutes: 9
summary: The log is a text file with commands, in the same form in which clients send them. It must give the same data every time it is read. So Redis leaves out commands that change nothing. And if a command depends on the time or on chance, Redis writes down its result.
versions: All examples in this lesson were read from the log of a Redis 7.0 server. Since Redis 7.0 the log can also hold comments with the time, if you turn them on.
objectives:
- Read a line of the log
- Predict which commands are written and which are not
- Explain why some commands look different in the log
concepts:
- Append-only file
- RESP
- TTL
- Timestamp
- Transaction
---
## problem: The code that lives forever

Imagine that Redis writes every command into its log exactly as you typed it. You send `SET code 77 EX 60`: the code is good for 60 seconds.

Now the server is switched off, and somebody starts it again the next morning. Redis reads the log and runs `SET code 77 EX 60`. The code is good again, for 60 more seconds, a day too late.

The log has to say something else.

## concept: The same result every time

The log is read again after each restart, on another day, perhaps on another computer. So there is one rule: **running the log again must always give the same data.**

Think of a diary. "Tomorrow I go to the dentist" is hard to understand a year later. "On 12 May I go to the dentist" is clear forever.

This leads to three cases:

| The command | What Redis writes |
|---|---|
| Changes nothing: `GET`, or `DEL` for a key that isn't there | Nothing |
| Always gives the same result: `SET`, `INCR`, `HSET` | The command as it is |
| Depends on the time, on chance or on rounding | A command with the result |

## visual: Send and compare

:::lab aof log

1. Press `SET city Pune`, then `GET city`. What is in the log?
2. Press `SET code 77 EX 60`. What does Redis write in place of `EX 60`?
3. Press `SPOP colours`. Why is there another command in the log?
4. Choose "As in the file". How does one command look in the file?

:::reveal What you should see
1. Only `SET city Pune`. A read changes nothing.
2. `PXAT` and a long number: the exact moment, in milliseconds since 1970.
3. `SPOP` takes a member by chance. The log says `SREM colours red`, so that the same member is removed again.
4. `*3 $3 SET $4 city $4 Pune`. This is [[RESP]], the form in which clients talk to Redis. `*3` means that three words follow, and `$4` that the next word has 4 letters.
:::

## example: How big does the log get?

In the file, `SET city Pune` needs 33 bytes. Let us count:

```text
*3 and a new line            4
$3 and SET, two lines    4 + 5
$4 and city, two lines   4 + 6
$4 and Pune, two lines   4 + 6
                            --
together                    33 bytes
```

(Each line ends with two bytes that you don't see.) A server with 5,000 such changes in a second writes 5,000 × 33 = 165,000 bytes in a second. In a day that is about 14 GB. The next lesson shows how Redis makes the log small again.

## application: Look into your own log

The log is in the folder `appendonlydir`, in files that end in `.incr.aof`. You can open them with any text program. This is useful in two cases:

- **You want to know what a program really sends.** The log shows every change in the right order.
- **Somebody ran `FLUSHALL` by mistake.** This command deletes everything, and it is the last line of the log. Stop Redis at once with `SHUTDOWN NOSAVE`. Make a copy of the folder, delete this last command in the file, and start Redis. The data is back. This works only if there was no rewrite in the meantime.

:::note trap
`redis-cli MONITOR` shows commands too, but as clients send them, reads included. It makes a busy server much slower. Don't use it on a real system for longer than a moment.
:::

## performance: Transactions stay together

The commands of a [[transaction]] are written with `MULTI` at the beginning and `EXEC` at the end. The same is true for the changes of a script. If the power is cut in the middle, there is no `EXEC`. After the restart, Redis doesn't run such a half transaction. So you get all its changes or none.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `propagateNow()` in `server.c` sends a change to the log and to the replicas. Both get the same commands.
- `rewriteClientCommandVector()` changes a command before it is written. For example, `spopCommand()` turns itself into `SREM`.
- `catAppendOnlyGenericCommand()` in `aof.c` writes a command in the form of RESP.
- With `aof-timestamp-enabled yes`, Redis adds lines such as `#TS:1798000000`. With them you can bring back the data of a certain moment. This is off by default, because older programs may not understand it.

## check: Check yourself

:::quiz
? Which of these commands is not in the log?
- [x] GET city
- [ ] INCR views
- [ ] SET city Pune
> A read changes nothing, so there is nothing to repeat after a restart.
? Why does Redis write `PXAT` with an exact moment, and not `EX 60`?
- [ ] It needs fewer bytes
- [x] So that the key ends at the same moment, whenever the log is read
- [ ] Because EX is an old command
> "In 60 seconds" would begin again at every start.
? The power is cut in the middle of a transaction. Only `MULTI` and one of two commands are in the log. What does Redis do after the start?
- [ ] It runs the one command
- [x] It runs none of them
- [ ] It asks the client for the missing part
> Without EXEC, the transaction isn't complete. All or nothing also counts after a restart.
:::

## challenge: What is in the log?

:::challenge aof-line

## next: The log gets longer and longer

Redis adds a line for every change. After a million `INCR` commands, the log has a million commands for a single number. The next lesson shows how Redis makes the log small again.

## refs
- src: server.c propagateNow | Sends a change to the log and to the replicas
- src: aof.c catAppendOnlyGenericCommand | Writes a command as RESP
- src: networking.c rewriteClientCommandVector | Replaces a command before it is written
- src: t_set.c spopCommand | SPOP becomes SREM
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/ | The append-only file, with the story about FLUSHALL
- doc: https://redis.io/docs/latest/develop/reference/protocol-spec/ | RESP, the form of the commands
