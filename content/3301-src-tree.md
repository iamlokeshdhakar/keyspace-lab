---
title: Reading the source tree
minutes: 11
summary: The source code of Redis has about 230,000 lines. Nobody reads them from the first to the last. You learn how the folders and files are named, how to find the code of any command in one minute, and which files are good to read first.
versions: The numbers of files and lines are from Redis 8.12.2.
objectives:
- Find the function of any command in one minute
- Know which files to read first
- Follow one command through its first checks
concepts:
- Source code
- Function
- Command
- Struct
- ACL
---
## problem: One question, 230,000 lines

Somebody asks you: "What exactly happens when `LPOP` takes the last element of a list?" The documentation says it in one sentence. You want to see it yourself.

You open the [[source code]] of Redis. There are 219 files, and the most important one alone has 8,826 lines. Where do you begin?

You don't have to be a C programmer for this module. If you have written some code in any language, you can follow.

## concept: A map of the city

You don't learn a city by walking through every street. You look at the map: here is the station, there is the market.

In Redis, almost everything is in the folder `src`. The names of the files tell you what is inside:

| You are looking for | Look in |
|---|---|
| The commands of a type | `t_string.c`, `t_list.c`, `t_hash.c`, `t_set.c`, `t_zset.c`, `t_stream.c` |
| Commands for all keys, such as `DEL` | `db.c` |
| How data is stored | `sds.c`, `dict.c`, `listpack.c`, `quicklist.c`, `zset_btree.c` |
| The centre, where everything meets | `server.c` and `server.h` |
| The network | `ae.c`, `networking.c`, `iothread.c` |
| Memory | `object.c`, `evict.c`, `expire.c` |
| The disk and the replicas | `rdb.c`, `aof.c`, `replication.c` |
| Clusters | `cluster.c`, `cluster_legacy.c` |

The folder `src/commands` has one small file for each command, 480 in all. They describe the command and name its [[function]].

The folder `deps` holds programs that other people have written, for example the language Lua. You can leave it alone.

## example: Find the code of LPOP

```bash
cd src
grep '"function"' commands/lpop.json
grep -n '^void lpopCommand' t_list.c
```

The first line answers `"function": "lpopCommand"`. The second one answers `914:void lpopCommand(client *c) {`. So the code begins at line 914 of `t_list.c`.

This works for every command, and it takes less than a minute. The little sign `^` means "at the beginning of a line". So you find the function itself, and not the places that call it.

## visual: The first checks of every command

Every [[command]] passes through the function `processCommand()`. It is a good place to begin. This lab shows a short piece of it. The bright lines belong to the step, and the text explains them in simple words.

:::lab source process-command

1. Press "Next step" until the end. Which three questions does Redis ask?
2. In which step does it know that the answer is "no"?
3. The function gives back `C_OK`, although the command was refused. Why?

:::reveal What you should see
1. Are you logged in? Is this command allowed inside `MULTI`? May this user run it with these keys?
2. In step 3. The [[ACL]] rules allow only reading, and `SET` writes.
3. `C_OK` doesn't mean "allowed". It means that the server has done its job and the connection can stay open.
:::

## application: What to read first

If you have an evening, read these, in this order:

1. **`ae.c`**, all 549 lines. This is the [event loop](/learn/src-ae).
2. **`sds.c`**, the first 400 lines. You see the style of the whole project.
3. **`server.c`**, but only the functions `main()`, `processCommand()`, `call()` and `beforeSleep()`.
4. **`t_string.c`**, the function `setGenericCommand()`. It is one whole command with all its options.
5. **`dict.c`**, the function `dictRehash()`.

Leave `module.c` with its 16,531 lines for later.

**Some tricks that help:**

- **Read the comment above a function first.** In Redis, it often says why something is done, and not only what.
- **Short names have a meaning.** `lp` is a listpack, `zsl` is a skip list, `zbt` is the B+ tree, and `RM_` is a function for modules.
- **`server.` is one big [[struct]]** with everything about the server, for example `server.maxmemory`. Search for such a name, and you see all places that use it.
- **`addReply` is an answer to the client.** Search for it, and you see everything that a command can say.
- **Read the tests.** `tests/unit/type/list.tcl` shows what every list command must do, also in strange cases.

:::note trap
The file `commands.def` looks like source code. But a program makes it from the small files in `src/commands`. If you want to change a description, change it there.
:::

## performance: Stop the server and look around

A debugger is a program that stops another program and shows its values. For this, build Redis without optimization, so that every line is still in its place:

```bash
make noopt
gdb --args src/redis-server --port 7777 --save ""
(gdb) break processCommand
(gdb) run
```

Send a command from a second window. The server stops at the first line of `processCommand()`. `bt` shows how it got there, and `next` goes one line further.

While it stops, it answers nobody. So do this only on your own computer.

## check: Check yourself

:::quiz
? You want to find the function of OBJECT FREQ. Where do you look first?
- [ ] In server.c
- [x] In the small file of this command, in src/commands
- [ ] In module.c
> The file object-freq.json has a line with the name of the function.
? What is in the file t_zset.c?
- [x] The commands for sorted sets, such as ZADD
- [ ] The tests for sets
- [ ] The time functions
> Files that begin with t_ hold the commands of one type.
? Why do you build with "make noopt" before you use a debugger?
- [ ] The server gets faster
- [ ] gdb can't open other programs
- [x] Then the program does its steps in the order of the source code
> A normal build moves and removes steps to be faster. Then the debugger jumps around.
:::

## challenge: Which file?

:::challenge which-file

## next: From the first line

You have the map. The next lesson starts Redis, and follows it from the first line until it is ready for clients.

## refs
- src: server.c processCommand | Every command passes here
- src: server.c main | The start of the program
- src: server.h redisCommand | The description of a command
- src: t_list.c lpopCommand | The end of our search
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/debugging/ | Finding errors with gdb
- doc: https://redis.io/docs/latest/operate/oss_and_stack/reference/internals/ | Notes about the inside of Redis
