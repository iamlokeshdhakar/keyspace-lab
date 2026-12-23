---
title: "Functions: scripts with a name"
minutes: 10
summary: A function is a script that you store on the server under a name of your own. It is saved with your data, so it is still there after a restart, and replicas have it too. Use functions when several programs need the same script. If only one program needs it, a normal script is simpler.
versions: Functions came with Redis 7.0.
objectives:
- Load a library and call its functions
- Say what happens to a function after a restart
- Choose between a script and a function
concepts:
- Script
- Replica
- Snapshot
- Main thread
---
## problem: Four copies, three mistakes

Four programs sell tickets, and each has its own copy of the script. You find a mistake and repair it, in one of them. For a week, the other three go on selling tickets that don't exist.

And if you look at the server, you see only `EVALSHA 7cd8f7fe...`. Which version is that? Nobody knows.

## concept: A tool that belongs to the workshop

Until now, everybody has brought their own tool. A **function** is a tool that hangs in the workshop, with a label. Everybody uses the same one.

Functions come in **libraries**. You load a whole library with one command:

```lua
#!lua name=stock

redis.register_function('take', function(keys, args)
  if tonumber(redis.call('GET', keys[1]) or '0') < tonumber(args[1]) then
    return redis.error_reply('SOLDOUT')
  end
  return redis.call('DECRBY', keys[1], args[1])
end)
```

- The first line says: this is Lua, and the library is called `stock`.
- `register_function` gives a name to a function: `take`.
- Keys and values come in as `keys` and `args`.

After `FUNCTION LOAD`, any program can call it:

```redis
FCALL take 1 stock:7 1
```

## example: On a real server

```text
> FCALL take 1 stock:7 1
(error) ERR Function not found
> FUNCTION LOAD "#!lua name=stock ..."
"stock"
> FCALL take 1 stock:7 1
(integer) 2
> FUNCTION LOAD "#!lua name=stock ..."
(error) ERR Library 'stock' already exists
```

The last error protects you: nobody replaces a library by accident. If you want to, write `FUNCTION LOAD REPLACE`. Then the old version works until the new one is ready.

From a file, it goes like this:

```bash
cat stock.lua | redis-cli -x FUNCTION LOAD REPLACE
```

## visual: Load it, call it

:::lab script functions

1. Press "FCALL". Then press "FUNCTION LOAD", and "FCALL" again.
2. Press "FUNCTION LOAD" once more. Then tick "with REPLACE" and press it again.
3. Press "Restart the server", and then "FCALL". Compare that with [the last lesson](/learn/lua-cache).
4. Press "FCALL_RO". Then type `peek` as the function, and press "FCALL_RO" again.
5. Choose the example "Says no-writes, but writes". Load it, and press "FCALL". When does Redis notice the lie?

:::reveal What you should see
1. First `Function not found`, then 2.
2. An error, and with `REPLACE` it works.
3. The function is still there. Scripts from `EVAL` would be gone.
4. `take` is refused, because it might write. `peek` has the flag `no-writes`, so it may run.
5. Not while loading. It notices it at the moment when the function wants to write.
:::

## concept: Promises

With a **flag**, a function makes a promise, and Redis keeps an eye on it:

| Flag | What it means |
|---|---|
| `no-writes` | I only read. So I may also run on replicas, and when the memory is full |
| `allow-oom` | I may write even when the memory is full |
| `no-cluster` | Don't run me in a cluster |

Without a flag, Redis thinks: this function writes. Then a replica refuses it, even if it only reads. So give `no-writes` to every function that only reads.

Scripts can do this too, with a first line like `#!lua flags=no-writes`.

## application: Script or function?

| | Script | Function |
|---|---|---|
| Where does the text live? | In your program | On the server |
| After a restart | Forgotten, sent again | Still there |
| Several programs | Each has its own copy | All use the same one |
| Two versions at once | Easy | Two names |

**One program, one script:** take a script. A new version of your program brings its new script with it.

**Several programs, one rule:** take a function. But then somebody has to look after it, like the tables of a database.

Three things to know:

- **In a cluster,** load the library on every primary. Redis doesn't share it.
- **If you save nothing,** neither snapshot nor log, the functions are gone after a restart too.
- **Whoever may load functions can do nearly everything on your server.** So give this right only to a few people.

:::note trap
Functions aren't faster than scripts. They run on the same main thread and stop everybody in the same way. What you win is order, not speed.
:::

## internals: A library is part of the data

This part is for people who like to read code. You don't need it for the questions.

`functionLoadCommand()` reads the first line and then runs the text once. During this, only `register_function` is allowed. `redis.call` doesn't exist yet. So a library can't change your data while it loads.

`rdbSaveFunctions()` writes the text of all libraries into each snapshot. The log and the replicas get the `FUNCTION LOAD`, too.

## check: Check yourself

:::quiz
? You load a library and restart the server. It saves snapshots. What does FCALL do?
- [x] It works
- [ ] It answers NOSCRIPT
- [ ] You have to load the library again
> Libraries are saved with the data. Scripts from EVAL aren't.
? A function has the flag no-writes, but it calls INCR. What happens?
- [ ] FUNCTION LOAD refuses it
- [x] It loads, and the call fails at INCR
- [ ] Nothing, the flag is only a hint
> Redis checks each command when it runs.
? Why would you make a function out of a script?
- [ ] It runs faster
- [x] Several programs then use the same version
- [ ] It can take back mistakes
> A function has one place and one name. Speed and mistakes are the same as in a script.
:::

## challenge: Script or function?

:::challenge script-or-function

## next: When everybody waits

Scripts and functions run on the main thread. What happens when one of them never ends?

## refs
- src: functions.c functionLoadCommand | Loads a library
- src: functions.c fcallCommandGeneric | FCALL and FCALL_RO
- src: rdb.c rdbSaveFunctions | Libraries in the snapshot
- src: script.c scriptPrepareForRun | Checks the flags
- doc: https://redis.io/docs/latest/develop/programmability/functions-intro/ | Functions
- doc: https://redis.io/docs/latest/commands/function-load/ | FUNCTION LOAD
