---
title: How modules plug in
minutes: 12
summary: A module is a file with program code that Redis loads into itself. It can add new commands and new types. You see a complete module in 15 lines, learn what happens when it is loaded, and when you should choose something simpler.
versions: Search, JSON, time series and the probabilistic types are modules that come with Redis since 8.0. MODULE LOAD is turned off by default since 7.0.
objectives:
- Read and understand a small module
- Say what a module can do to your server
- Choose between a script and a module
concepts:
- Command table
- Function
- Script
- Process
- Replica
---
## problem: The command that is missing

You want to count visitors, and the counter should end 60 seconds after the first visitor. That needs two commands, `INCR` and `EXPIRE`. If your program crashes between them, the counter stays for ever.

A Lua [[script]] can do both in one step. But what if you need your own kind of data, or a library that is written in C? A script can't do that.

`JSON.SET` and `FT.SEARCH` had the same problem. They are not in the heart of Redis. They come from modules.

## concept: A new cook in the kitchen

A client is like a guest: it orders at the counter. A script is like a recipe that you hand in. A module is a new cook who works in the kitchen, with a key to every cupboard.

This makes modules powerful, and also dangerous:

- They are quick, because they work inside the [[process]] of Redis.
- If a module crashes, Redis crashes.
- If a module wants to read all your data, nothing stops it.

A module can add commands, types of data, timers and settings. For this it uses about 400 functions that begin with `RedisModule_`.

## example: A whole module

```c
#include "redismodule.h"

int Count(RedisModuleCtx *ctx, RedisModuleString **argv, int argc) {
    if (argc != 2) return RedisModule_WrongArity(ctx);
    RedisModule_AutoMemory(ctx);
    RedisModuleCallReply *n = RedisModule_Call(ctx, "INCR", "!s", argv[1]);
    if (RedisModule_CallReplyType(n) == REDISMODULE_REPLY_INTEGER &&
        RedisModule_CallReplyInteger(n) == 1)
        RedisModule_Call(ctx, "EXPIRE", "!sc", argv[1], "60");
    return RedisModule_ReplyWithCallReply(ctx, n);
}
int RedisModule_OnLoad(RedisModuleCtx *ctx, RedisModuleString **argv, int argc) {
    if (RedisModule_Init(ctx, "hits", 1, REDISMODULE_APIVER_1) == REDISMODULE_ERR)
        return REDISMODULE_ERR;
    return RedisModule_CreateCommand(ctx, "hits.count", Count, "write deny-oom", 1, 1, 1);
}
```

`Count` is the new command. It calls `INCR`. If the answer is 1, this is the first visitor, and it calls `EXPIRE` too. `RedisModule_OnLoad` runs when Redis loads the file, and gives the command its name.

Look at two small things:

- **The `!` in `"!s"`** means: pass this change on to the log and to every [[replica]]. If you forget it, only this one server changes, and there is no warning.
- **The numbers `1, 1, 1`** say that the first argument is a key. The ACL rules and the cluster need to know this.

We built this module with the header file of 8.12.2 and loaded it into a real server, version 7.0.15:

```text
> HITS.COUNT a
(integer) 1
> HITS.COUNT a
(integer) 2
> TTL a
(integer) 60
```

## visual: How it gets in

:::lab source module-load

1. Go through the steps. Which name must every module have inside?
2. What does Redis check before it loads the file?
3. From which step on can the code of the module do everything?

:::reveal What you should see
1. `RedisModule_OnLoad`. If the name is missing, Redis closes the file again.
2. If the file may be executed. We tried it with a file without this right, and Redis refused to start: `It does not have execute permissions`.
3. From step 2, `dlopen()`. The code is then a part of the program.
:::

## concept: An ordinary command

`HITS.COUNT` gets an entry in the [[command table]], like `GET`. Only the pointer `proc` leads to another [[function]]: `RedisModuleCommandDispatcher()`. It prepares some things and then calls the function of the module.

So everything around it stays the same. The command passes the same checks. It is in the slow log, and also in `INFO commandstats`.

## application: Script or module?

| Choose | When |
|---|---|
| Two commands in `MULTI` | The second command doesn't need the answer of the first |
| [A script or a function](/learn/lua-functions) | A little logic with a few keys |
| A module | A new kind of data, a library in C, or work in more threads |

Our counter is a job for a script. We only wrote it as a module because it is short.

Load a module with a line in `redis.conf`:

```text
loadmodule /opt/redis/hits.so
```

`MODULE LOAD` on a running server is turned off by default. Leave it like this. Who may use it can run any code on your computer.

:::note trap
A module with its own type of data is hard to remove. The data on the disk holds values that only this module can read. Without the module, Redis doesn't start.
:::

## performance: What does it cost?

Calling a function of a module costs almost nothing extra. `RedisModule_Call()` costs more, because the inner command goes through many of the usual steps. A quicker way is to open the key directly, with `RedisModule_OpenKey()`. But then you must pass the changes on yourself, with `RedisModule_ReplicateVerbatim()`.

Slow work belongs in another thread. `RedisModule_BlockClient()` lets the client wait while Redis goes on with the others.

## internals: Your own type of data

This part is for people who like to read code. You don't need it for the questions.

- `RM_CreateDataType()` in `module.c` makes a new type. Inside `module.c`, all functions begin with `RM_` and not with `RedisModule_`.
- The name of a type has exactly nine letters or signs, for example `ReJSON-RL`. Together with a version, it becomes a number that stands before each value in the file.
- The module brings functions for its type: one to save a value, one to load it, one to free it, and more.

## check: Check yourself

:::quiz
? A module calls INCR with "s" and not with "!s". What goes wrong?
- [ ] INCR gives an error
- [x] The replicas and the log don't get the change
- [ ] Nothing, both are the same
> The exclamation mark means "pass it on". Redis gives no warning when it is missing.
? You remove a module that had its own type of data. What happens at the next start?
- [ ] Redis skips these keys
- [ ] These keys become strings
- [x] Redis stops while it loads the data
> Nobody else can read these values, and Redis doesn't throw data away silently.
? Your job: add 1 to a counter, and set an end if it is new. What do you choose?
- [x] A script
- [ ] A module
- [ ] A new version of Redis
> This is a little logic with one key. A module is too much for that.
:::

## next: What is inside a key?

Now you know how the server works from the outside to the command. The next module opens the keys and values themselves.

## refs
- src: module.c moduleLoad | Loads the file
- src: module.c RM_CreateCommand | Makes the entry in the table
- src: module.c RedisModuleCommandDispatcher | Calls the function of the module
- src: module.c RM_CreateDataType | A new type
- src: module.c RM_BlockClient | Work in another thread
- doc: https://redis.io/docs/latest/develop/reference/modules/ | About modules
- doc: https://redis.io/docs/latest/develop/reference/modules/modules-api-ref/ | All functions for modules
