---
title: "Send a script only once: EVALSHA"
minutes: 9
summary: Redis remembers every script and gives it a short name of 40 characters. With EVALSHA you send only this name. But the server can forget it, for example after a restart. Then it answers NOSCRIPT, and your program sends the whole text once more. Most libraries do this for you.
versions: Since Redis 7.4, the server keeps only the 500 scripts from EVAL that were used last.
objectives:
- Call a script by its short name
- Handle the answer NOSCRIPT
- Avoid filling the memory with copies of one script
concepts:
- Script
- Bandwidth
- Pipelining
- Replica
---
## problem: Two thousand bytes for one number

Your script has grown to 2,000 characters. You run it 5,000 times in a second. That's 10 MB in every second, and it's always the same text.

It's like reading out the whole recipe to the cook every time, and not just saying "the soup, please".

## concept: A name made from the text

When Redis sees a script for the first time, it calculates a short name from its text, with a method called **SHA1**. The name always has 40 characters:

```text
7cd8f7fe2f0769a444bf5e3da982ce159e3796a1
```

The same text always gives the same name, on every server. If you change one letter, the name is completely different.

Redis keeps the script under this name. After that, the name is enough:

```redis
EVALSHA 7cd8f7fe2f0769a444bf5e3da982ce159e3796a1 1 stock:7 1
```

## example: The server doesn't know it yet

This is from a real server:

```text
> EVALSHA 7cd8f7fe... 1 stock:7 1
(error) NOSCRIPT No matching script. Please use EVAL.
> EVAL "local left = ..." 1 stock:7 1
(integer) 2
> EVALSHA 7cd8f7fe... 1 stock:7 1
(integer) 1
```

`EVAL` has run the script, and also stored it. So programs do this:

1. Always send `EVALSHA`.
2. If the answer is `NOSCRIPT`, send the whole text once with `EVAL`.

You don't have to build this yourself. In redis-py it's one line:

```python
sell = r.register_script(text)
sell(keys=["stock:7"], args=[1])      # EVALSHA, and after NOSCRIPT the whole text
```

## visual: Forget and learn again

:::lab script cache

1. Press "EVALSHA". What does the server answer? Press "EVAL" and then "EVALSHA" again.
2. Press "Restart the server" and then "EVALSHA". The stock is still there. What is missing?
3. Press "SCRIPT LOAD" and then "EVALSHA". Did `SCRIPT LOAD` run the script?
4. Change one letter in the text, for example in `SOLDOUT`. Look at the short name and at "Does the server know it?".

:::reveal What you should see
1. First `NOSCRIPT`. After `EVAL`, the short name works.
2. The script. The server saves your data, but not the scripts that it remembers.
3. No, it only stores it and gives back the short name. The stock changes only with `EVALSHA`.
4. The name is completely different, and the server doesn't know it.
:::

## concept: When does the server forget?

- **After a restart.** Scripts are only in the memory.
- **After a [failover](/learn/replication-failover).** The new primary may never have seen your script.
- **After `SCRIPT FLUSH`.** This deletes all of them.
- **When there are too many.** Since Redis 7.4, only the 500 scripts from `EVAL` that were used last are kept. Those from `SCRIPT LOAD` stay.

So `NOSCRIPT` isn't a disaster. It's a normal answer that your program must know.

## application: One text, not thousands

This is the most common mistake:

```python
r.eval(f"return redis.call('GET', 'user:{id}')", 0)     # wrong
r.eval("return redis.call('GET', KEYS[1])", 1, f"user:{id}")   # right
```

In the first line, every user gives another text. So Redis has to translate and store a new script for each user. In older versions, this fills the memory until somebody notices.

**Check it on your server:** `INFO memory` shows `number_of_cached_scripts`. For a normal program, this is a small number, maybe ten or twenty. If it's in the thousands, somebody puts values into the text.

:::note trap
In a [pipeline](/learn/net-pipelining), you see `NOSCRIPT` only at the end, when the other commands have already run. So before a pipeline, load the script with `SCRIPT LOAD`.
:::

## performance: What do you save?

You save bytes on the way, and nothing else. The script itself runs just as long. For a script with 100 characters there is hardly any difference. For one with 2,000 characters it's worth it.

Redis also has to calculate the short name from the text with every `EVAL`. With `EVALSHA`, it gets the name right away.

## internals: A table of scripts

This part is for people who like to read code. You don't need it for the questions.

`evalGenericCommand()` looks for the short name in a table. If it isn't there, `luaCreateFunction()` translates the text once and stores the result. `luaScriptsLRUAdd()` keeps the list of the 500 that were used last.

A script that was loaded with `SCRIPT LOAD` isn't in this list, so it's never thrown out.

## check: Check yourself

:::quiz
? EVALSHA has worked for months. After a failover, it answers NOSCRIPT. Why?
- [ ] The short name is different on every server
- [x] The new primary has never seen this script
- [ ] The script has expired
> The scripts that a server remembers aren't part of the data. Send the whole text once, and it works again.
? INFO shows 80,000 cached scripts. What is the most likely reason?
- [ ] The program has 80,000 users who are online
- [x] Values are written into the text of the script
- [ ] The server hasn't been restarted for a long time
> Each value makes a new text and a new script. Use KEYS and ARGV.
? Does a script run faster with EVALSHA than with EVAL?
- [ ] Yes, about ten times
- [ ] Yes, it runs beside the main thread
- [x] No, only fewer bytes travel
> The work inside is the same.
:::

## challenge: What does the server answer?

:::challenge noscript-or-not

## next: A name that you choose yourself

A name like `7cd8f7fe...` tells nobody anything. And the server forgets it. Functions have a real name, and they stay.

## refs
- src: eval.c evalGenericCommand | Looks for the script by its name
- src: eval.c luaCreateFunction | Translates and stores it
- src: eval.c luaScriptsLRUAdd | Keeps at most 500
- doc: https://redis.io/docs/latest/commands/evalsha/ | EVALSHA
- doc: https://redis.io/docs/latest/commands/script-load/ | SCRIPT LOAD
- doc: https://redis.io/docs/latest/develop/programmability/eval-intro/ | The script cache
