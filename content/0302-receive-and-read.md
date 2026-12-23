---
title: How Redis receives and reads a command
minutes: 13
summary: A command arrives as bytes over a TCP connection. The bytes can come in pieces, or several commands can come at once. Redis collects them in a query buffer and takes the parts out as soon as they are complete. This is called parsing.
versions: The behaviour was tried on a Redis 7.0.15 server and compared with the source code of 8.12.2. Newer versions read several commands of one client in advance.
objectives:
- Explain why a command can arrive in pieces
- Say what waits in the query buffer, and when Redis runs the command
- Tell a broken message from a command with a mistake
concepts:
- TCP
- Query buffer
- RESP
- Byte
- Operating system
- Pipelining
---
## problem: The network doesn't know your commands

Your program sends `SET photo:7` with a picture of 2 MB. For your program that is one command. For the network it is a long row of bytes.

The network sends the row in many small packets. So when Redis looks for the first time, perhaps only a small piece is there. How does Redis know where the command ends? And what does it do until the rest arrives?

## concept: A connection is a stream of bytes

Redis and your program talk over [[TCP]]. TCP makes two promises:

- All bytes arrive, unless the connection breaks.
- They arrive in the order in which they were sent.

But TCP doesn't promise that they arrive together. Think of a letter that is sent page by page. The pages come in the right order, but on Monday you may have only the first two.

So three things can happen when Redis looks:

- **One complete command is there.** This is normal for short commands.
- **Only a piece of a command is there.** This happens with big values or on a slow network.
- **Several commands are there.** This happens when a program sends the next command without waiting for the answer. This is called [[pipelining]].

Redis must handle all three. The format [[RESP]] makes that possible, because each part says first how long it is.

## example: Fifteen bytes of thirty-five

Take `SET user:1 John`. As a RESP message it has 35 [[bytes|byte]]:

```text
*3\r\n $3\r\nSET\r\n $6\r\nuser:1\r\n $4\r\nJohn\r\n
```

`*3` means "three parts". `$6` means "the next part has 6 bytes". Each `\r\n` is the end of a line and counts as 2 bytes. The spaces between the parts are only here to make it easier to read.

Now only the first 15 bytes arrive:

```text
*3\r\n $3\r\nSET\r\n $6
```

- Redis reads `*3`. It now knows that it needs three parts.
- It reads `$3` and `SET`. The first part is complete.
- It finds `$6`, but the end of this line is missing. More digits could follow: it could become `$65`. So Redis can't use these 2 bytes yet.

Redis keeps the part `SET` and the 2 bytes `$6`, and waits. A real server shows both when you type `CLIENT LIST` at this moment: `qbuf=2` and `argv-mem=3`.

## concept: The query buffer

The place where the 2 bytes wait is the [[query buffer]]. It is a piece of memory that belongs to one client. Redis works with it in three moves:

1. It copies the new bytes from the [[operating system]] to the end of the buffer.
2. It takes out every part that is complete.
3. When all parts of a command are there, it runs the command. If nothing complete is there, it stops here.

"Waiting" doesn't mean that Redis stands still. It simply goes on to the next client. When more bytes arrive for the first client, the operating system tells Redis, and Redis goes on where it stopped.

So a client with a slow network doesn't hold up the others.

## visual: Let a command arrive in pieces

In this lab you decide how many bytes arrive at once. The first box shows what is on its way, the second what waits in the query buffer, and the third the finished parts.

:::lab buffers in

1. Leave "One command" and "10 bytes at a time". Press "The next bytes arrive" until nothing is on the way. How many parts are finished after each press?
2. Press "Three commands together" and "All at once". Then press "The next bytes arrive". What does Redis do with 84 bytes at once?
3. Press "A broken message" and let it arrive. What does Redis answer?

:::reveal What you should see
1. After 10 bytes: none, because `SE` is only a piece of `SET`. After 20 bytes: 1 part. After 30 bytes: 2 parts. After all 35 bytes the command is complete, and only now Redis runs it.
2. It finds three complete commands and runs them one after another. It needed to ask the operating system for data only once.
3. A protocol error, and then it closes the connection. After `$six` Redis can't know where the next part begins.
:::

## application: Two kinds of mistakes

| | A command with a mistake | A broken message |
|---|---|---|
| Example | `SETT user:1 John` | A length that is not a number |
| The message itself | is correct | can't be read |
| Answer | `ERR unknown command` | `ERR Protocol error` |
| The connection | stays open | is closed |

You will almost never see a protocol error, because the client library writes the messages for you. If you see one, something is talking to Redis that doesn't speak its language. Often it is a web browser or a health check that sends HTTP to port 6379, or a program that expects [[TLS]] on a port without it.

There are also limits, so that one client can't fill the memory:

- One part can have at most 512 MB (`proto-max-bulk-len`).
- The query buffer of one client can have at most 1 GB (`client-query-buffer-limit`). After that Redis closes the connection.
- A client that hasn't logged in yet gets much smaller limits.

## performance: Reading costs more than you think

For a short command, the work inside Redis is tiny. Asking the operating system for the bytes takes longer. Such a request is a [[system call]].

**An example.** A program sends 100 short commands. If it waits for each answer, Redis has to ask at least 100 times. If it sends all 100 together, they fit into one or two reads, and Redis runs them one after another. The program also saves 99 trips through the network.

Big values cost in another way. All of the 2 MB of a picture must arrive before Redis can run the command. The other clients are served in between. But the client itself waits, and Redis needs the memory for the bytes that are already there.

## internals: The functions behind it

- `readQueryFromClient()` copies the new bytes into the query buffer. It reads once for each client and then goes on. Usually it asks for about 16 KB.
- `processInputBuffer()` repeats until nothing complete is left. If the first byte is `*`, the message is RESP. Anything else is an **inline command**: a line of plain text, such as `PING`. That is why you can type commands with a simple tool such as `telnet`.
- `processMultibulkBuffer()` takes out the parts. `c->multibulklen` counts how many parts are still missing, and `c->bulklen` is the length of the next one. So Redis remembers where it stopped.
- For a part of 32 KB or more, Redis gives the buffer exactly the right size. Then the buffer itself can become the value, and Redis doesn't have to copy a big value a second time.

## check: Check yourself

:::quiz
? Only half of a command has arrived. What does Redis do?
- [ ] It waits for the rest and serves nobody else until then
- [x] It keeps the half in the query buffer and serves other clients
- [ ] It answers with an error
> The operating system tells Redis when more bytes arrive. Until then Redis works for others.
? How does Redis know that a part of a message is complete?
- [ ] By a pause in the data
- [ ] Each network packet contains exactly one part
- [x] The message says before each part how many bytes it has
> RESP writes the length first. Pauses and packets mean nothing.
? What happens after a protocol error?
- [x] Redis closes the connection
- [ ] Redis skips the broken part and goes on
- [ ] Redis guesses what was meant
> Redis can't know where the next command begins, so it can't go on.
:::

## challenge: What is still waiting?

:::challenge bytes-waiting

## next: May this command run?

Redis now has the parts of the command: a name and its details. In the next lesson Redis looks up the name and decides whether the command may run.

## refs
- src: networking.c readQueryFromClient | Copies the new bytes
- src: networking.c processInputBuffer | Goes on until nothing complete is left
- src: networking.c processMultibulkBuffer | Takes out the parts
- src: networking.c processInlineBuffer | Commands as plain text
- doc: https://redis.io/docs/latest/develop/reference/protocol-spec/ | The message format RESP
- doc: https://redis.io/docs/latest/develop/reference/clients/ | How Redis handles clients and their buffers
- doc: https://redis.io/docs/latest/develop/using-commands/pipelining/ | Many commands at once
