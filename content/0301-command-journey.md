---
title: What happens when you send a command
minutes: 12
summary: A command goes through ten steps, from your program over the network into Redis and back. Redis receives it, looks it up, checks it, runs it and then sends the answer. If you know the steps, an error message tells you where to look. The next lessons look at each part more closely.
versions: In the newer 8.x versions, Redis already looks up the command while it reads the message, so that I/O threads can do that work.
objectives:
- Describe the way of a command through the server, step by step
- Say at which step an error was found, and what to do about it
- Name the three places where a command can lose time
concepts:
- Client
- RESP
- Main thread
- Query buffer
- Command table
- Output buffer
- Append-only file
---
## problem: Between Enter and OK

You type `SET user:1 John` and see `OK`. It looks as if only one thing happened. In fact Redis did much more. It received the message and found out what `SET` is. It checked whether you may use it. Then it saved the value and sent an answer.

When a command fails, one of these steps refused it. When a command is slow, one of these steps had to wait. So it helps to know them.

## concept: Ten steps

Think of an order in a restaurant. You tell the waiter what you want. The waiter takes the order to the kitchen and checks that the kitchen can make it. Then the cook makes it, and the waiter brings it to your table. A command goes the same way: from your program over the network to Redis, and back again.

| Step | What happens |
|---|---|
| 1. Program sends | Your client library writes the command as a message in [[RESP]] |
| 2. Command travels | A connection carries the bytes to the server |
| 3. Receive | Redis copies the bytes into a [[query buffer]], a piece of memory for data that comes in |
| 4. Read the parts | Redis takes the message apart: `SET`, `user:1`, `John` |
| 5. Look up | Redis looks for `SET` in its table of commands |
| 6. Check | Redis checks whether the command may run now |
| 7. Run | The command does its work, so the data changes or is read |
| 8. Prepare the reply | Redis puts the answer into an [[output buffer]], a piece of memory for data that goes out |
| 9. Reply travels | Redis sends the answer over the connection |
| 10. Program reads | Your client library turns the answer into a value for your program |

Steps 3 to 8 happen inside Redis. For a short command they often take only a few millionths of a second.

## visual: Follow a command

The picture shows the three places: your program, the TCP connection and Redis. You can press every step at any time and read what happens there, what can go wrong, and what there is at that moment.

:::lab journey

1. Leave `SET user:1 John` in the box. Press "Next step" until the end, and read each step. When does the data change, and when does your program know it?
2. Press `SETT user:1 John`, a command with a spelling mistake. At which step does Redis refuse it?
3. Press `SET user:1`, where the value is missing. At which step does Redis notice that?
4. Press `GET queue`. The key `queue` holds a list. At which step does the error come up?

:::reveal What you should see
1. The data changes at step 7, but your program gets the answer only at step 10. If the connection breaks in between, the data has changed and the program doesn't know it.
2. At step 5, "Look up". The name isn't in the table. Redis skips the steps "Check" and "Run".
3. At step 6, "Check". `SET` needs at least two parts after its name.
4. At step 7, "Run". The command itself has to look at the value before it can notice that it is a list.
:::

## application: What an error tells you

The first word of an error shows which step found the problem:

| Error starts with | Step | What it means | What you can do |
|---|---|---|---|
| `ERR unknown command` | Look up | Redis doesn't know this name | Check the spelling, or the version of your server |
| `ERR wrong number of arguments` | Check | Something is missing, or there is too much | Look up how to write the command |
| `NOAUTH` | Check | The client hasn't logged in | Send the password with `AUTH` |
| `NOPERM` | Check | This user may not do that | Use another user, or change the rights |
| `OOM` | Check | The memory limit is reached | Make room, or raise `maxmemory` |
| `READONLY` | Check | This server is a [[replica]], which only takes changes from its [[primary]] | Send the change to the primary |
| `LOADING` | Check | The server has just started and is still loading its data | Wait a moment and try again |
| `MOVED` | Check | In a [[cluster]], another server has this key | Use a client library that knows clusters |
| `WRONGTYPE` | Run | The key holds another kind of value | Look at it with `TYPE` |
| `ERR syntax error` | Run | An option is misspelt or in the wrong place | Look up how to write the command |

For all errors from "Look up" and "Check", the command never ran. So it didn't change your value. The two errors from "Run" in this table didn't change anything either.

## performance: Three places where time is lost

For a short `GET`, step 7 is only a small part of the time. When a command feels slow, there are three places to look at:

1. **The way.** The bytes have to travel there and back (steps 2 and 9). Inside one building this often takes less than 1 ms. To another continent it takes 100 ms and more. No setting of Redis can change that.
2. **The line in front of Redis.** Redis runs one command at a time. If the command before yours is slow, yours has to wait.
3. **The work itself.** Step 7 takes long when a command has to look at a lot of data, for example `KEYS *`.

**An example.** Client A sends a command that runs for 200 ms. A moment later, client B sends a quick `GET`. The [[main thread]] is busy, so the `GET` has to wait almost 200 ms before Redis even receives it (step 3). Client B sees a slow `GET`, although nothing is wrong with it.

## internals: The same steps in the source code

- **Receive:** `readQueryFromClient()` copies the bytes from the connection into the query buffer.
- **Read the parts:** `processInputBuffer()` turns the bytes into a list of texts, called `argv`.
- **Look up:** `preprocessCommand()` finds the entry in the table of commands. An entry says how many parts the command needs, whether it can change data, and which function does the work.
- **Check:** `processCommand()` makes all the checks. If one fails, it writes an error into the output buffer and stops.
- **Run:** `call()` starts the function of the command, here `setCommand()`, and measures its time. If the data has changed, it passes the command on to the append-only file and the replicas.
- **Prepare the reply:** `addReply()` puts the answer into the output buffer.
- **Reply travels:** `beforeSleep()` first writes to the append-only file. Then it calls `handleClientsWithPendingWrites()`, which sends the answers.

The table of commands is made from the files in the folder `src/commands/`, one for each command. You can read an entry on a real server with `COMMAND INFO set`. The word `write` in the answer means that a replica refuses the command from normal clients. The word `denyoom` means that Redis refuses it when the memory is full.

The order in `beforeSleep()` matters if the setting `appendfsync` is `always`. Then the change is already saved on the disk when the client reads `OK`.

## check: Check yourself

:::quiz
? When does the data of a SET really change?
- [ ] When your program sends the command
- [x] At the step "Run", before the answer is sent
- [ ] When your program has read OK
> The answer only reports what has already happened.
? A quick GET takes 200 ms. Which reason fits?
- [x] A long command of another client was running at that moment
- [ ] The key has a long name
- [ ] Redis checked the command twice
> Redis runs one command at a time. The GET waited in front of Redis.
? You get an error that starts with READONLY. Has the command changed some of your data?
- [ ] Yes, maybe a part of it
- [x] No, it was refused before it ran
- [ ] Only if you send it a second time
> READONLY comes from the step "Check". The step "Run" never happened.
:::

## challenge: Put the steps in order

:::challenge journey-order

## next: The first steps in detail

You have seen the whole way of a command. The next lesson looks more closely at the first steps: how bytes from the network become a command.

## refs
- src: networking.c readQueryFromClient | Receive
- src: networking.c processInputBuffer | Read the parts
- src: server.c preprocessCommand | Look up
- src: server.c processCommand | Check
- src: server.c call | Run
- src: networking.c addReply | Prepare the reply
- src: server.c beforeSleep | First the file, then the answers
- src: networking.c handleClientsWithPendingWrites | Sends the answers
- doc: https://redis.io/docs/latest/develop/reference/clients/ | How Redis handles clients
- doc: https://redis.io/docs/latest/commands/command-info/ | COMMAND INFO
