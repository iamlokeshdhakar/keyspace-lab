---
title: One script instead of many commands
minutes: 10
summary: A script is a small program that runs inside Redis. It can read, decide and write in one step, and nobody can come in between. So it needs only one trip and never has to try again. But it stops everybody else while it runs, and if it fails halfway, the changes that it has already made stay.
versions: EVAL works in every version. Functions came with Redis 7.
objectives:
- Replace a WATCH loop with a script
- Say what happens when a script fails halfway
- Choose between a command, MULTI, WATCH and a script
concepts:
- Script
- Atomic
- Transaction
- Race condition
- Main thread
---
## problem: Seventeen thousand tries

In the last lesson, eight programs counted to 4,000 with `WATCH`. The result was right. But they needed 17,767 tries, because they disturbed each other all the time.

The reason is the way. The value travels to your program, your program thinks, and the answer travels back. In this time, somebody else is quicker.

## concept: Bring the thinking to the data

Imagine that you ask in a shop: "Is there one left?" You go home, think about it, and come back. Of course somebody else has bought it.

Or you say right away: "**If** there is one left, I take it." Then nobody can come in between.

That is a [[script]]. You write a few lines in the language Lua and send them to Redis. Redis runs them **like one single command**, on its [[main thread]]. So nobody comes in between, and nothing has to be tried again.

## example: Take money, but only if there is enough

```lua
local balance = tonumber(redis.call('GET', KEYS[1]) or '0')
local amount  = tonumber(ARGV[1])
if balance < amount then
  return 0
end
redis.call('DECRBY', KEYS[1], amount)
return 1
```

You send it with `EVAL`, then the number of keys, the keys, and the other values:

```redis
EVAL "...the script..." 1 balance 80
```

Always give the names of the keys as keys, and don't build them inside the script. In a [cluster](/learn/cluster-slots), Redis has to know before it starts whether they are all on this server.

We ran the test from the last lesson with a script that reads and writes:

| How | Programs at once | The number at the end | Tries |
|---|---|---|---|
| `WATCH` | 32 | 4,000 | 48,995 |
| A script | 32 | 4,000 | 4,000 |

Both are right. But with `WATCH`, each change needed about twelve tries, and with the script always one.

## visual: One script against WATCH

:::lab transactions race

1. Choose "WATCH", and press "A and B in turns, to the end". Count the lines under "What the server got, in this order".
2. Choose "One script", and press the same button. Count again.
3. Press "Reset". Can you find any order of A and B in which too much money is given out?

:::reveal What you should see
1. 12 lines, and one of the two had to begin again.
2. 2 lines, one for each program. Whoever comes first gets the money, and the other one is refused.
3. No. There is nothing in between, where the other one could disturb.
:::

## concept: Nothing is taken back here either

A script isn't a safety net. If it fails in the middle, **the first half stays.** We tried it: a script takes 5 from Alice and then wants to add them to a key that is a list.

```text
> EVAL "redis.call('DECRBY','alice',5) redis.call('INCRBY','bob',5)" 2 alice bob
(error) WRONGTYPE Operation against a key holding the wrong kind of value
> GET alice
"35"          before it was 40
```

So do it in this order: **first check everything, then write.**

## application: Which tool for which job?

| What you want | Use |
|---|---|
| Change one number | `INCRBY`, `DECRBY` |
| Several changes that belong together, without a decision | `MULTI` and `EXEC` |
| Read, let your *program* decide, write | `WATCH` |
| Read, decide by a simple rule, write | A script |
| The same key is wanted by very many programs | A script |

**Keep scripts small.** While a script runs, [all other clients wait](/learn/problem-overload). A loop over a million elements stops your shop.

**Many programs, one script?** Since Redis 7 you can store it on the server under a name, as a **function**. Then you call it with `FCALL`. [Module 26](/learn/lua-eval) is about scripts and functions in detail.

:::note trap
Don't put values into the text of the script, like `"... GET user:" + id`. Then every user makes a new script, and Redis has to translate and store each one. Use `KEYS` and `ARGV`, so that the text is always the same.
:::

## internals: Inside, it's like a client

This part is for people who like to read code. You don't need it for the questions.

`evalCommand()` begins the work. The function `scriptCall()` in `script.c` runs each `redis.call()`, nearly like a command from a real client. It checks the rights and the slot of the key again.

When the script is done, Redis sends only its changes to the log and the replicas, between `MULTI` and `EXEC`. The script itself isn't sent. So a replica never calculates something different.

## check: Check yourself

:::quiz
? Why does a script never have to try again?
- [ ] It locks the keys
- [x] Nothing else runs between its reading and its writing
- [ ] Redis repeats it until it works
> The main thread runs the whole script before it does anything else.
? A script makes two changes, and then the third one fails. What is left?
- [x] The first two changes
- [ ] Nothing
- [ ] All three
> Redis takes nothing back. So check everything first, and write then.
? Your program has to ask another service before it decides. What fits?
- [ ] A script
- [ ] MULTI and EXEC alone
- [x] WATCH, with a quick service
> A script can't call other services. With WATCH, your program decides. But if it takes long, somebody is more likely to come in between.
:::

## challenge: Choose the tool

:::challenge tx-which-tool

## next: Is it safe now?

`EXEC` has answered, or your script has. And in the next second the power goes off. What is left?

## refs
- src: eval.c evalCommand | Runs a script
- src: script.c scriptCall | A command from inside a script
- src: server.c propagatePendingCommands | Only the changes travel on
- doc: https://redis.io/docs/latest/develop/programmability/eval-intro/ | Scripts with EVAL
- doc: https://redis.io/docs/latest/develop/programmability/functions-intro/ | Functions
- doc: https://redis.io/docs/latest/commands/eval/ | EVAL
