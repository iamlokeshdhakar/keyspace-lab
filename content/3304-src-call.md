---
title: Command tables and call()
minutes: 12
summary: A client sends the word GET, and a function in C runs. In between is a table with all commands, and one function that surrounds every command. You learn how the table is made, and how Redis notices that a command has changed something.
versions: Every command has its own small JSON file since Redis 7.0. Measuring the processor time in call() is new in 8.12.
objectives:
- Follow the name of a command to its function
- Say in which order Redis checks a command
- Explain which commands go to the replicas, and why
concepts:
- Command
- Command table
- Pointer
- Arity
- Replica
---
## problem: Who wrote this into the log?

You look into the append-only file. `INCR hits` is there. `GET` is not. `DEL missing` is not there either, although `DEL` changes data. And `SET k v EX 10` is there, but with other words.

You search the code of all these commands. Not one of them writes into the log. So who does it?

## concept: A form for every command

In an office, every kind of request has a form. It says who may ask, how many fields there are, and which desk does the work.

In Redis, this form is a small file. This is a part of `src/commands/get.json`:

```json
"GET": {
    "arity": 2,
    "function": "getCommand",
    "command_flags": ["READONLY", "FAST"],
    "acl_categories": ["STRING"]
}
```

- The [[arity]] is 2: the word `GET` and one key.
- The function is `getCommand()`.
- The flags say that it only reads, and that it is quick.

A program makes one big table from all 480 files. At the start, Redis puts it into its [[command table]]. There, each command has a [[pointer]] to its function, with the short name `proc`.

## example: What happens to a command

1. The client sends `GET name`.
2. Redis looks for `get` in the command table.
3. `processCommand()` checks if the command may run.
4. `call()` runs it, through the pointer `proc`.
5. After that, `call()` looks if something has changed.

The checks in step 3 have a fixed order. The client sees only the first problem:

| Check | Error |
|---|---|
| Does the command exist? Is the number of arguments right? | `ERR unknown command`, `ERR wrong number of arguments` |
| Is the client logged in? May this user do it? | `NOAUTH`, `NOPERM` |
| In a cluster: is the key on another server? | `MOVED` |
| Is there memory? | `OOM` |
| Did the last save work? Are there enough replicas? | `MISCONF`, `NOREPLICAS` |
| Is this a replica, and does the command write? | `READONLY` |
| Is the data still loading? | `LOADING` |

## visual: Around one line

:::lab source call

1. Go through the steps. Which single line is the command itself?
2. How does `call()` find out that `INCR` has changed something?
3. What would `dirty` be at the end, if the command were `GET hits`?

:::reveal What you should see
1. `c->cmd->proc(c);`. Everything around it is the same for all commands.
2. The number `server.dirty` counts every change of the data. `call()` compares it before and after: 41 and 42.
3. 0. `GET` changes nothing, so nobody passes it on.
:::

## concept: Only real changes are passed on

Now you know the answer to the riddle. `call()` never looks at the name of the command. It looks only at the number of changes.

- **`GET`** changes nothing.
- **`DEL missing`** changes nothing either, because the key doesn't exist.
- **`INCR hits`** makes one change. So Redis passes it on to the append-only file and to every [[replica]].

What about `SET k v EX 10`? A replica may run this command some seconds later. Then ten seconds would end later, too. So Redis passes on the exact time of the end instead. `SPOP` takes a random member. Here Redis passes on which member it was. Otherwise each replica would take another one.

**The rule:** a command that is passed on must give the same result everywhere, at any time.

## application: More than one change

A script calls `INCR` two times. Redis doesn't pass on each of them at once. It collects them, and when the script is over, it sends all of them together:

```text
MULTI
INCR a
INCR b
EXEC
```

So the replica also gets all or nothing.

:::note trap
Do you write a module, or a change for Redis itself? If your code changes data and forgets to add to `server.dirty`, nothing is passed on. The replicas then slowly become different, and there is no error message.
:::

## performance: What does it cost?

`call()` reads the clock twice and changes some counters. This is very little. Most of the time goes to the network.

The time that `call()` measures is only the time of the command. It holds no waiting and no network. So the slow log can be empty while your clients wait for a long time. [The lesson about the slow log](/learn/perf-slowlog) says more about this.

`INFO commandstats` shows the counters of the table for each command: how often it ran, how long it took, and how often it was refused.

## internals: More in the code

This part is for people who like to read code. You don't need it for the questions.

- `struct redisCommand` in `server.h` has two halves. The first is the form from the JSON file. The second half holds the counters.
- `setImplicitACLCategories()` in `server.c` adds groups. A command with `READONLY` gets into `@read`. One with `ADMIN` gets into `@admin` and `@dangerous`. What is not `@fast` is `@slow`.
- `propagatePendingCommands()` sends the collected changes. If there is more than one, it puts `MULTI` and `EXEC` around them.
- In a debugger, `watch server.dirty` stops at every line that changes data.

## check: Check yourself

:::quiz
? Why doesn't DEL missing reach the replicas?
- [ ] DEL is never passed on
- [x] The key doesn't exist, so nothing has changed
- [ ] The replica would give an error
> Redis compares the number of changes before and after the command. It is the same.
? A client that is not logged in sends GET with three arguments. Which error comes?
- [x] Wrong number of arguments
- [ ] NOAUTH
- [ ] LOADING
> Redis checks the number of arguments first, and gives only the first problem.
? A script calls INCR twice. What does the replica get?
- [ ] The text of the script
- [ ] Two separate commands, with other commands in between
- [x] Both together, between MULTI and EXEC
> Redis collects the changes until the script is over.
:::

## challenge: Does the replica hear of it?

:::challenge passed-on

## next: Commands from outside

The table is full after the start, but it isn't closed. The next lesson shows how a module puts its own commands into it.

## refs
- src: server.c processCommand | All checks, in their order
- src: server.c call | Around every command
- src: server.c populateCommandTable | Fills the table
- src: server.c setImplicitACLCategories | Groups from flags
- src: server.c propagatePendingCommands | Adds MULTI and EXEC
- doc: https://redis.io/docs/latest/commands/command-info/ | The same table, for clients
