---
title: Server initialization
minutes: 11
summary: When Redis starts, it does about ten things in a fixed order. It opens its port before it has loaded the data. You learn the order, the reason for it, and how to use this knowledge when a server doesn't start or says LOADING.
objectives:
- Put the steps of the start in the right order
- Explain why clients get LOADING
- Read the log and say where the start stopped
concepts:
- Function
- Port
- Configuration file
- Append-only file
- Keyspace
---
## problem: It is running, but it doesn't work

You restart a server with 40 GB of data. The program is running, and you can connect. But every command gets the same answer: `LOADING Redis is loading the dataset in memory`.

Your health check only tests if the [[port]] is open. It says "all is well", and sends the visitors to this server for four minutes.

The function `main()` explains what happened. The port opens first, and the data comes later.

## concept: A shop opens in the morning

First you turn on the light. Then you read the notes from yesterday, put up the shelves, and unlock the door. Only then do you bring the goods in. A customer who comes early can enter, and hears: "One moment, please, we are still unpacking."

`main()` in `server.c` does the same. These are its most important steps:

| Step | [[Function]] | What it does |
|---|---|---|
| 1 | `initServerConfig()` | Gives every setting its default value |
| 2 | `loadServerConfig()` | Reads your [[configuration file]] |
| 3 | `initServer()` | Makes the event loop and the empty databases |
| 4 | `moduleLoadFromQueue()` | Loads the modules |
| 5 | `ACLLoadUsersAtStartup()` | Reads the users and their rights |
| 6 | `initListeners()` | Opens the ports |
| 7 | `InitServerLast()` | Starts the background threads and I/O threads |
| 8 | `loadDataFromDisk()` | Loads the data |
| 9 | `aeMain()` | Works for the clients, until you stop it |

## example: Why in this order?

Each step needs something from the steps before it:

- **Defaults before your file.** If your file doesn't name a setting, there must already be a value.
- **Your file before the databases.** Redis must know how many databases you want.
- **Modules before users.** A rule for a user can name a command of a module.
- **Modules before data.** The data can hold values that only a module understands. If the module is missing, Redis stops. Otherwise it would lose these values.
- **Ports before data.** With a closed port, a server looks dead. With an open one, clients at least get an answer.

During the loading, Redis looks at its clients again and again, after every 512 KB. So `INFO` works. Most other commands get `LOADING`, also `PING`.

## visual: The middle of the start

Step 3 makes the empty databases. This is the piece of code:

:::lab source init-server

1. Go through the steps. How many tables does one database have for its keys? How many would it have in a cluster?
2. Which tables are for clients that wait for something?
3. Look at step 6. Why does Redis take this memory now, and not later?

:::reveal What you should see
1. One table without a cluster, and up to 16,384 in a cluster, one for each slot.
2. The ones with `blocking`, `ready`, `stream` and `watched` in their names. They are all empty at the start.
3. Redis needs this memory when it is full and has to delete keys. At that moment, it could be hard to get new memory.
:::

## application: What this is good for

**A better health check.** Send `PING`, and accept only the answer `PONG`. An open port is not enough. `INFO persistence` shows `loading:1`, and in `loading_eta_seconds` about how many seconds are left.

**A server that doesn't start.** The last lines of the log tell you the step:

| The log says | Where it stopped |
|---|---|
| `FATAL CONFIG FILE ERROR` | Step 2, there is a mistake in your file |
| `Can't load module` | Step 4 |
| `Failed listening on port` | Step 6, often because another program uses the port |
| `Can't handle RDB format version` | Step 8, the data comes from a newer Redis |

**A replica.** It first loads its own file, and only then does it call the primary. So its restart takes two times: loading, and catching up.

**Settings that need a restart.** Often they are used only in one of these steps. `databases` is needed in step 3, and never again. So `CONFIG SET` can't change it.

## internals: Stop at each step

This part is for people who like to use a debugger. You don't need it for the questions.

```bash
gdb --args src/redis-server --port 7777 --save ""
(gdb) break initServer
(gdb) break loadDataFromDisk
(gdb) break aeMain
(gdb) run
```

At the first stop, `print server.dbnum` already shows the number of databases. But `print server.db` shows an address of zero, because they don't exist yet. Type `finish`, and look again.

## check: Check yourself

:::quiz
? What does a client get while the server loads its data?
- [ ] A closed door: no connection at all
- [x] A connection, and LOADING for most commands
- [ ] Old data from the last snapshot
> The ports open before the data is loaded.
? A module was there last week. Now it is missing, and Redis doesn't start. Why?
- [x] The data has values that only this module can read
- [ ] The module had the port open
- [ ] All users were in the module
> Redis stops, because it would lose the values otherwise.
? Why does Redis read your settings before it makes the databases?
- [ ] The databases are in the settings file
- [ ] The order doesn't matter
- [x] The settings say how many databases there are
> A step can use only what the steps before it have prepared.
:::

## challenge: From main to the first client

:::challenge startup-order

## next: The last step

`aeMain()` runs until the server stops. It is a loop around one function. The next lesson reads this function line by line.

## refs
- src: server.c main | The whole list
- src: server.c initServer | Step 3
- src: server.c InitServerLast | The threads
- src: server.c loadDataFromDisk | Step 8
- src: networking.c processEventsWhileBlocked | How a loading server still answers
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/debugging/ | Finding errors with gdb
