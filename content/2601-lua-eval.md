---
title: "Your first script: EVAL"
minutes: 11
summary: With EVAL you send a small Lua program to Redis. It runs next to the data and in one piece, so nobody can come in between. This lesson shows how to write one, how to give it keys and values, and what comes back. A script that fails halfway takes nothing back.
versions: The same in Redis 7 and 8.
objectives:
- Write a script that reads, decides and writes
- Tell KEYS from ARGV
- Say what happens after a mistake in the middle
concepts:
- Script
- Atomic
- Main thread
- Race condition
---
## problem: The last three

There are three tickets left, and hundreds of people click at the same moment. Your program has to read the number, check it, and take one away. In between, somebody else is quicker.

[The lesson about scripts and transactions](/learn/tx-scripts) has shown the idea: don't bring the data to the program. **Bring a small program to the data.**

Now you write one.

## concept: The parts of a script

Imagine a note for a helper in a warehouse: "Go to shelf 7. If there is at least one left, take one away, and tell me how many remain. If not, tell me: sold out." The helper does it all in one go, and nobody else gets to the shelf in the meantime.

```lua
local left = tonumber(redis.call('GET', KEYS[1]) or '0')
if left < tonumber(ARGV[1]) then
  return redis.error_reply('SOLDOUT')
end
return redis.call('DECRBY', KEYS[1], ARGV[1])
```

Read it line by line:

1. `redis.call('GET', ...)` runs a normal Redis command. The answer is a text, so `tonumber` makes a number out of it. If there is no such key, take `'0'`.
2. Is there less than we want? Then `return` an error. `return` ends the script.
3. Otherwise take it away, and return the new number.

The language is **Lua**. It's small and easy to read. The most important thing: Lua counts from 1, not from 0.

## example: Send it

```text
> SET stock:7 3
OK
> EVAL "local left = ..." 1 stock:7 1
(integer) 2
```

After the text of the script comes a number. It says how many of the next words are names of keys:

```text
EVAL "..."  1  stock:7  1
            |  |        |
            |  KEYS[1]  ARGV[1]
            one key
```

- **`KEYS`** are the names of all keys that the script touches. [In a cluster](/learn/lua-cluster), Redis needs them to find the right server.
- **`ARGV`** are all other values.

Never write a value into the text of the script. It's slower, and it's as dangerous as a query that somebody can change from outside.

## visual: Run it, and break it

:::lab script eval

1. Press "EVAL" until nothing is left. What is the answer then? Read what the script did each time.
2. Choose the example "Fails halfway" and run it. The second command is a mistake. Look at the keys below: is the first change still there?
3. Choose "Catch the mistake". It makes the same mistake with `redis.pcall`. What is different?
4. Choose "Answers that change". Seven values go in. What comes out?

:::reveal What you should see
1. 2, 1, 0, and then `SOLDOUT only 0 left`. The last time, the script read the number, and didn't write anything.
2. Yes. The key `half` has the value `written`. Nothing was taken back.
3. The script isn't stopped. It gets the mistake as a value, and decides itself what to do.
4. Only five. 3.99 has become 3, and `true` has become 1. And the list ends at the first `nil`, so the last value is missing.
:::

## concept: Mistakes and answers

**There is no undo.** What a script has written before a mistake stays. So always check first, and write last.

- `redis.call`: a mistake ends the script, and your program gets the error.
- `redis.pcall`: you get the mistake as a table with the field `err`, and the script goes on.

**Some answers change on the way:**

| In Lua | Your program gets |
|---|---|
| `3.99` | 3. The part after the point is lost |
| `true` | 1 |
| `false` or `nil` | nil |
| `{'a', nil, 'b'}` | Only `a` |

If you need a number with a point, send it as a text: `return tostring(3.99)`.

## application: Where scripts are good

- **Check, then change:** stock, limits, "only if it's still mine". An example is giving back a lock.
- **Several keys in one step,** if the second change depends on the first.

And where not:

- **A command can already do it.** `INCRBY`, `SET ... NX EX 60` or `GETDEL` need no script.
- **Heavy work.** Sorting and reports belong in your program. While a script runs, [everybody waits](/learn/lua-slow).

:::note trap
A script is program code. So keep it in a file of its own, together with the rest of your program, and test it. A long text in quotation marks, somewhere in the middle, will be forgotten.
:::

## internals: What is sent to the replicas

This part is for people who like to read code. You don't need it for the questions.

`evalCommand()` in `eval.c` starts the script. Each `redis.call` goes through `luaRedisGenericCommand()`, which works like a small client inside the server.

A script may use the clock or a random number. If a replica ran it too, it would get other results. So Redis sends **only the changes** to the replicas and into the log, with `MULTI` and `EXEC` around them if there are several. Try the example "Dice and time" in the lab: a time like "in 60 seconds" is also sent as a fixed moment.

## check: Check yourself

:::quiz
? A script writes one key, and its next command fails. What is in Redis then?
- [ ] Nothing has changed
- [x] The first change is still there
- [ ] Redis runs the script again
> A script is atomic: nobody comes in between. But a mistake takes nothing back.
? What does the 2 mean in EVAL "..." 2 a b c?
- [ ] The script runs twice
- [x] a and b are names of keys, and c is a value
- [ ] The script is two lines long
> The number says how many of the next words are keys.
? A script ends with return 0.75. What does your program get?
- [ ] 0.75
- [x] 0
- [ ] 1
> The part after the point is lost. Send it as a text if you need it.
:::

## challenge: What comes back?

:::challenge script-answers

## next: The same text, again and again

Your script has 200 characters, and you send it a thousand times in a second. That can be shorter.

## refs
- src: eval.c evalCommand | Starts a script
- src: script_lua.c luaRedisGenericCommand | redis.call and redis.pcall
- src: script_lua.c luaReplyToRedisReply | How values change on the way
- src: server.c propagatePendingCommands | Only the changes travel on
- doc: https://redis.io/docs/latest/develop/programmability/eval-intro/ | Scripts with EVAL
- doc: https://redis.io/docs/latest/develop/programmability/lua-api/ | All functions, and how values change
