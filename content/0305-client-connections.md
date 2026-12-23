---
title: "Connections: from hello to goodbye"
minutes: 13
summary: Every client has its own connection to Redis. Redis remembers a few things about each one, and it can hold thousands of them. Opening a connection is slow compared with a command. So a program should open a few connections, keep them and use them again. This is called a connection pool.
versions: The replies come from a Redis 7.0.15 server. The normal values of maxclients, timeout and tcp-keepalive are the same in 8.12.2.
objectives:
- Describe what Redis does when a client connects and when it leaves
- Read a line of CLIENT LIST
- Calculate how many connections your programs open together
concepts:
- Connection
- Connection pool
- Socket
- TCP
- Client library
- Round trip
---
## problem: ERR max number of clients reached

A shop runs on a few servers and everything works. Then it adds more servers for a big sale. Suddenly some of them get this answer from Redis:

```text
ERR max number of clients reached
```

But Redis isn't busy at all. It runs only a few hundred commands per second. How can it be full?

It isn't full of work. It is full of connections.

## concept: What happens when a client connects

A [[connection]] is an open line between a program and Redis. It works like a phone call: you dial once and then say many sentences. When a program connects, this happens:

1. The program and the server exchange a few short messages, so that both know that the line is open. This is the job of [[TCP]].
2. Redis looks at the number of its clients. The setting `maxclients` says how many it accepts, and it is normally 10,000. If the number is reached, Redis sends the error and closes the line.
3. Redis makes a small record for the new client: a number, its address, the time, and room for incoming and outgoing bytes.
4. If there is a password, the client logs in. After that it can send commands.

The connection stays open until one side closes it. Normally Redis doesn't close a quiet connection, even if nothing happens for hours.

## example: Look at the connections

`CLIENT LIST` shows one line for each client. Here is a real line, with only the most important parts:

```text
id=3 addr=127.0.0.1:45700 name=shop age=52 idle=4 qbuf=0 omem=0 tot-mem=22298 cmd=get
```

| Part | What it means |
|---|---|
| `id=3` | The number of this client. Redis never uses it for another one while it runs |
| `addr` | The address and the port from which the client came |
| `name=shop` | A name that the program chose |
| `age=52` | The connection has been open for 52 seconds |
| `idle=4` | The last command came 4 seconds ago |
| `qbuf=0` | No bytes wait in the query buffer |
| `omem=0` | No answers wait in extra blocks of the output buffer |
| `tot-mem=22298` | The memory that Redis needs for this client, in bytes |
| `cmd=get` | The last command |

The name is useful. With `CLIENT SETNAME shop`, a program gives its connection a name. Most client libraries have a setting for that. Then you see at once which program has opened hundreds of connections.

`CLIENT KILL ID 3` closes the connection with the number 3. The program notices this at the next command, and most libraries then connect again.

## performance: Why you keep a connection open

Before a program can send its first command, it has to open the connection. That takes at least one [[round trip]]: a message there and one back.

**An example.** The way to Redis and back takes 0.5 ms, and the work of a `GET` takes almost no time.

| | Open a new line for each command | Keep one line open |
|---|---|---|
| Open the connection | 0.5 ms | already done |
| Send `GET` and read the answer | 0.5 ms | 0.5 ms |
| Together | 1 ms | 0.5 ms |

So a new connection for each command doubles the time. With a password and with [[TLS]] it gets even slower, because both need more messages before the first command.

## concept: The connection pool

A web program answers many users at the same time. If all of them shared a single simple connection, they would have to wait for each other. If everybody opened a new one, it would be slow.

A [[connection pool]] solves this. The program opens a few connections and keeps them. Each request borrows one, uses it and gives it back. It works like the shopping trolleys of a supermarket: a hundred trolleys are enough for thousands of customers a day, because nobody keeps one.

Almost all client libraries have a pool. You only choose its size.

## application: How many connections do you need?

First calculate how many you **open**. Each running copy of your program has its own pool:

```text
servers × programs on each server × size of the pool = connections
```

**An example.** 20 servers run 8 programs each, and each pool has 50 connections. That makes 20 × 8 × 50 = 8,000. It fits below 10,000. For the sale the shop adds 10 servers: 30 × 8 × 50 = 12,000. Now it is too many, although each server does the same as before.

Then ask how many you **need**. A connection is busy only while a command is on its way. Say one program sends 2,000 commands per second and each takes 0.5 ms. Then only 1 connection is busy on average, because 2,000 × 0.0005 s = 1. A pool of 5 or 10 leaves enough room for busy moments.

So the best answer to "max number of clients reached" is usually a smaller pool, not a higher `maxclients`.

Three more tips:

- Give the connection back also when an error happens. If a program forgets this, the pool runs empty.
- Commands that wait, such as `BLPOP`, keep their connection for the whole time. Give them connections of their own.
- `INFO clients` shows the number of connections now. `rejected_connections` in `INFO stats` shows how many were refused.

## concept: How a connection ends

| What happens | How Redis notices it |
|---|---|
| The program closes it | The operating system tells Redis at once |
| An administrator uses `CLIENT KILL` | Redis closes it itself |
| The client reaches a limit, or sends a broken message | Redis closes it itself |
| The client is quiet for longer than `timeout` | Redis closes it itself. Normally `timeout` is 0, and that means never |
| The other computer loses power, or a cable breaks | Nobody says anything |

The last case needs a trick. The operating system asks a quiet client now and then: "Are you still there?" The setting is `tcp-keepalive`, and it is normally 300 seconds. If no answer comes several times, the connection is closed. Without this, dead connections would stay in the list for a very long time.

When a connection ends, everything that belonged only to it is gone: an unfinished transaction, subscriptions to channels and the name. The keys stay, because they belong to the server and not to the client.

## internals: Where this is in the source code

- A new connection is an event like any other. `acceptCommonHandler()` compares the number of clients with `maxclients`.
- `createClient()` makes the record, a `struct client`. It also asks the operating system to report when this [[socket]] has data.
- Each connection needs a number from the operating system, called a file descriptor. Redis wants `maxclients` plus 32 of them. If the operating system gives it fewer, Redis lowers `maxclients` and writes a warning to its log.
- `clientsCronHandleTimeout()` looks for clients that have been quiet for too long. It never closes replicas, clients that wait in a command such as `BLPOP`, or clients that receive Pub/Sub messages.
- `freeClient()` removes everything at the end.

## check: Check yourself

:::quiz
? Why does a program keep its connections open?
- [x] Because opening a new one takes extra trips through the network
- [ ] Because Redis deletes the keys of a client that leaves
- [ ] Because Redis accepts each program only once
> The keys stay when a client leaves. Opening the line is what costs time.
? 5 servers run 4 programs each, and each program has a pool of 30. How many connections can Redis see?
- [ ] 30
- [ ] 120
- [x] 600
> 5 × 4 × 30 = 600. Each program has a pool of its own.
? A quiet client has sent nothing for two hours. What does Redis do with normal settings?
- [ ] It closes the connection
- [x] It keeps the connection open
- [ ] It deletes the client's keys
> timeout is 0 by default, so Redis never closes a connection only because it is quiet.
:::

## challenge: Will it fit?

:::challenge count-connections

## next: One thread for all of them

Redis can hold thousands of connections. But only one thread runs the commands of all these clients. The next lesson shows how that works.

## refs
- src: networking.c acceptCommonHandler | The check of maxclients
- src: networking.c createClient | The record of a new client
- src: timeout.c clientsCronHandleTimeout | Closes quiet clients, if you want that
- src: networking.c freeClient | The end of a connection
- src: server.c adjustOpenFilesLimit | What the operating system allows
- doc: https://redis.io/docs/latest/develop/reference/clients/ | How Redis handles clients
- doc: https://redis.io/docs/latest/commands/client-list/ | Every part of a line of CLIENT LIST
- doc: https://redis.io/docs/latest/commands/client-kill/ | CLIENT KILL
