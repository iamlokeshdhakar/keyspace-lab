---
title: Run the command and send the answer
minutes: 14
summary: When a command runs, Redis does its work in memory and puts the answer into an output buffer. It sends the answer a moment later. If a client reads its answers too slowly, they pile up in this buffer and use memory. So a command can be quick while its client still waits.
versions: The behaviour of a slow client was tried on a Redis 7.0.15 server. The slow log also shows processor time from version 8.12.
objectives:
- Say what Redis does around the work of a command
- Explain why the answer isn't sent at once
- Find out where the time goes when a quick command seems slow
concepts:
- Output buffer
- Append-only file
- Main thread
- Slow log
- Keyspace
- Buffer
---
## problem: Redis is quick, and the client still waits

A program reads a report from Redis with `GET report`. The developer measures 200 ms. The administrator looks at the server and says: "This GET took 0.05 ms."

Both are right. They measure different things. To see why, you have to know what happens after the checks: the work, the answer and the way back.

## concept: What happens around the work

When all checks are passed, Redis starts the function that belongs to the command. For `INCR hits` it does this:

1. **Find the key.** Redis looks for `hits` in its main table, the [[keyspace]].
2. **Do the work.** It adds 1 to the number.
3. **Prepare the answer.** It writes the new number into the [[output buffer]] of this client.
4. **Pass the change on.** Because data has changed, Redis notes the command for the [[append-only file]] and for the [[replicas|replica]], if there are any.

Until all this is done, no other command runs. The [[main thread]] doesn't stop in the middle to serve somebody else. That is why another client never sees a command that is only half finished.

A few commands wait on purpose, for example `BLPOP`, which waits for a new entry in a list. They don't hold up the others. Redis puts their client aside and goes on.

## example: A write that changes nothing

Not every write command is passed on:

| Command | What it does | Passed on? |
|---|---|---|
| `GET hits` | It only reads | No |
| `INCR hits` | The number changes | Yes |
| `DEL nothing-here` | The key doesn't exist | No |

Redis doesn't decide this by the name of the command. It counts the changes. If the count is the same before and after the command, there is nothing to pass on. So the file and the replicas get only what matters.

## concept: Why the answer waits a moment

The answer is ready, but Redis doesn't send it yet. First it serves the other clients that have sent something. Then it sends all answers. There are two reasons:

- **It saves work.** Sending means asking the operating system, and that takes time. If one client has sent ten commands, all ten answers can go out together.
- **It is safer.** Before Redis sends the answers, it writes the changes to the append-only file, if that is on. So normally nobody reads `OK` before the change has been given to the file. With the setting `appendfsync always`, Redis even waits until the disk has really saved it.

For a person this moment is far too short to notice. On a server that isn't too busy, it is much less than a millisecond.

## visual: A client that reads slowly

Redis can only send as fast as the client reads. Between the two there is only a little room, in the memory of the two operating systems. In this lab that room is 100 KB. The rest has to wait in the output buffer.

:::lab buffers out

1. Press "Ask for 200 KB (GET report)" once. How much waits in Redis?
2. Press it two more times. Then press "Another client sends PING". Does the other client have to wait?
3. Press "The client reads" until nothing is left.
4. Press "Reset" and "Limit of 500 KB". Then ask three times again.

:::reveal What you should see
1. 100 KB. The other 100 KB have already gone out.
2. 500 KB now wait in the memory of Redis. The other client gets its answer at once.
3. Each time the client reads 100 KB, Redis sends the next 100 KB. In the end it has read 600 KB.
4. The third request would make 500 KB wait. That reaches the limit, so Redis closes the connection.
:::

## application: Protect the memory of the server

An answer that nobody reads uses memory. A few slow clients that ask for big answers can fill a server. Redis has a limit for this, with the name `client-output-buffer-limit`. It is different for each kind of client:

| Kind of client | Limit at the start |
|---|---|
| Normal clients | None |
| Clients that receive messages (Pub/Sub) | 32 MB, or 8 MB for 60 seconds |
| Replicas | 256 MB, or 64 MB for 60 seconds |

Normal clients have no limit, because most of them ask one question and read the answer before they ask the next. If a limit is reached, Redis closes the connection and frees the memory.

What you can do in your program:

- Ask for less at a time. Read a big list in pieces with `LRANGE jobs 0 99`, not all at once.
- Read each answer to its end.
- Set a time limit in the client library. But remember: if the time is over, the command may still have run. Only your program stopped waiting. So send it again only if running it twice does no harm.

## performance: Where the 200 ms went

Redis keeps a list of slow commands, the [[slow log]]. `SLOWLOG GET 10` shows the latest ten entries. Normally Redis notes every command that ran for 10 ms or more. But it measures **only the time in which the command runs**. These things are not in it:

- the way through the network, there and back
- the time in which the command waited, because another command was running
- the time in which the answer waited in the output buffer
- the time in which your program worked with the answer

So a client can report a slow command that isn't in the slow log. There are three usual reasons:

1. **Another command was slow.** The quick command had to wait behind it. The slow log then contains the other command. [The lesson about slow commands](/learn/loop-head-of-line) shows how to find it.
2. **The answer was big.** Look at `STRLEN report`. A big value needs time in the network.
3. **The client was slow.** `CLIENT LIST` shows `omem`, the memory of the answers that wait. If this number is high, the client reads too slowly.

## internals: The functions behind it

- `call()` starts the function of the command and measures its time. It compares a counter of changes, `server.dirty`, before and after.
- `addReply()` adds the answer to the output buffer. The first 16 KB go into a fixed piece of memory that each client has. Bigger answers get extra blocks in a list.
- `beforeSleep()` writes the append-only file and then calls `handleClientsWithPendingWrites()`, which sends the answers.
- `writeToClient()` stops after about 64 KB for one client, so that a big answer doesn't hold up the others. If something is left, Redis asks the operating system to say when there is room again, and goes on then.

## check: Check yourself

:::quiz
? When does Redis send the answer to the client?
- [ ] While the command is still running
- [ ] Directly after each command, before it looks at the next client
- [x] After it has dealt with the clients that had sent something, and after it has written to the append-only file
> The answer first goes into the output buffer. Redis sends it a moment later.
? A client says that a GET took 200 ms. This GET isn't in the slow log. What can be the reason?
- [x] The GET had to wait while a long command of another client was running
- [ ] The slow log only contains commands that change data
- [ ] The key didn't exist
> The slow log measures only the time in which a command runs, not the time in which it waits.
? A client asks for big answers and doesn't read them. Where are they?
- [ ] On the disk of the server
- [x] In the output buffer, in the memory of the server
- [ ] Redis throws them away
> They use memory until the client reads them or the connection is closed.
:::

## challenge: Where does the time go?

:::challenge where-is-the-time

## next: The connection itself

You followed a command there and back. The next lesson looks at the connection between the two: how it begins, what it costs and how it ends.

## refs
- src: server.c call | Runs the command and measures its time
- src: networking.c addReply | Puts the answer into the buffer
- src: server.c beforeSleep | First the file, then the answers
- src: networking.c handleClientsWithPendingWrites | Sends the answers
- src: networking.c writeToClient | Sends a part of a big answer
- src: networking.c checkClientOutputBufferLimits | The limits
- doc: https://redis.io/docs/latest/develop/reference/clients/ | Output buffers and their limits
- doc: https://redis.io/docs/latest/commands/slowlog-get/ | What an entry of the slow log contains
