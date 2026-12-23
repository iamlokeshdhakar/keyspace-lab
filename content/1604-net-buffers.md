---
title: Client buffers and backpressure
minutes: 12
summary: Redis keeps two buffers for each client, one for commands and one for answers. If a client reads too slowly, its answers fill the memory. Redis has limits for subscribers and replicas and closes the connection when they are passed. Normal clients have no limit, so set maxmemory-clients.
versions: maxmemory-clients came with Redis 7.0. Since 8.12, the soft limit for replicas is never lower than repl-backlog-size.
objectives:
- Name the two buffers of a client
- Predict when Redis closes the connection of a slow client
- Protect the memory with maxmemory-clients
concepts:
- Query buffer
- Output buffer
- Backpressure
- Pub/Sub
- Eviction
- Replica
---
## problem: Where did the memory go?

A small program listens to a busy channel and draws a diagram. One afternoon its computer is overloaded, and it reads very slowly. The memory of Redis goes up and up. Redis even starts to delete keys, although nobody has added data. After a while the program loses its connection, and the memory is free again.

Where was this memory? And who closed the connection?

## concept: Two buffers for each client

Redis keeps two pieces of memory for every client:

- **The [[query buffer]]** holds what the client has sent and Redis hasn't run yet.
- **The [[output buffer]]** holds answers that Redis couldn't send yet.

**An example.** A channel brings 3 MB in a second, but the listener reads only 2. So 1 MB more is waiting after each second. After half a minute, 30 MB are waiting for this one client.

Think of a restaurant with a small shelf between the kitchen and the waiters. The kitchen puts plates on it, and a waiter takes them away. If a waiter is slow, the shelf fills up. The kitchen can't cook forever for somebody who never comes.

The output buffer grows when Redis writes faster than the client reads:

- a program that listens to a channel and is too slow
- a very big answer
- a pipeline whose answers nobody reads

Both buffers count as used memory. So they compete with your keys for `maxmemory`. That is why Redis deleted keys in our story.

## concept: The limits

Somebody has to say "stop". When a system tells the sender that it can't take any more, this is called [[backpressure]]. Redis can't slow down everybody who writes to the channel. So it closes the connection of the slow client.

The setting is `client-output-buffer-limit`. It has three numbers for each kind of client:

| Kind of client | Hard limit | Soft limit | For how long |
|---|---|---|---|
| Normal | none | none | |
| Replica | 256 MB | 64 MB | 60 seconds |
| Listens to a channel | 32 MB | 8 MB | 60 seconds |

- **Hard limit:** Redis closes the connection at once.
- **Soft limit:** Redis starts a clock. If the buffer stays above the limit for longer than 60 seconds, Redis closes the connection. If it falls below in between, the clock starts again from 0.

## visual: A client that reads too slowly

:::lab network buffers

1. Redis has to send 3 MB in a second, and the client reads 2. Press "10 seconds later" a few times. When is the connection closed?
2. Press "Connect again". Set "Redis has to send" to 2.5 MB/s, and watch the soft limit.
3. Do the same with "The client reads" at 2.5 MB/s, too.
4. Choose "A normal client". What stops the buffer now? Then set `maxmemory-clients` to 100 MB.

:::reveal What you should see
1. After 32 seconds, at the hard limit of 32 MB.
2. The buffer passes 8 MB after 16 seconds, and the clock starts. After 64 seconds the hard limit comes first.
3. The buffer stays empty. A client that is just fast enough has no problem.
4. Nothing stops it. With `maxmemory-clients`, Redis closes the connection when all clients together need more than 100 MB.
:::

:::note simulation
A real connection has buffers in the operating system too. We tried it with Redis 7.0.15 and a listener that never read. It was closed after 37 messages of 1 MB, not after 32.
:::

## concept: One limit for all clients together

Normal clients have no limit of their own. Usually that is fine, because a normal client sends a command and reads the answer. But ten thousand clients with 1 MB each are 10 GB.

`maxmemory-clients` limits the memory of all clients together. It is 0 at first, and that means off. You can write a size or a part of `maxmemory`:

```redis
CONFIG SET maxmemory-clients 5%
```

If the clients need more, Redis closes connections, and it begins with the client that needs the most. It never does this to a [[replica]]. A program for monitoring can protect itself with `CLIENT NO-EVICT on`.

## application: What should you do?

- **Listeners:** expect that Redis closes the connection of a slow one. It has to connect again, and the messages in between are lost. If no message may be lost, use a stream.
- **Normal clients:** set `maxmemory-clients` to about 5% of `maxmemory`.
- **Replicas with a lot of data:** if new replicas lose their connection again and again while they copy, the limit is too small. [Module 20](/learn/replication-fullsync) explains this copy.
- **Look for the slow client:** `CLIENT LIST` shows `omem` for each client. This is the memory for answers in extra blocks.

`INFO stats` counts closed connections: `client_output_buffer_limit_disconnections` for the output buffer, and `evicted_clients` for `maxmemory-clients`.

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `checkClientOutputBufferLimits()` compares the buffer with the limits, every time an answer is added.
- `closeClientOnOutputBufferLimitReached()` closes the connection a moment later. At this point, Redis may still be in the middle of a command.
- `evictClients()` handles `maxmemory-clients`. It sorts clients by their size into groups, and starts with the group of the biggest.
- The query buffer has a limit too, `client-query-buffer-limit`. It is 1 GB.

## check: Check yourself

:::quiz
? The buffer of a listener is at 10 MB for 50 seconds, then at 7 MB, and then at 10 MB again. When does Redis close the connection?
- [ ] 10 seconds later
- [x] If it now stays above 8 MB for more than 60 seconds
- [ ] At once
> Below 8 MB, the clock goes back to 0.
? Can a slow listener make Redis delete keys?
- [x] Yes, its buffer counts as used memory
- [ ] No, buffers don't count
- [ ] Only if maxmemory-clients is set
> The buffer and the keys share maxmemory. If the buffer grows, less room is left for keys.
? Which clients have no limit for their output buffer at first?
- [x] Normal clients
- [ ] Clients that listen to a channel
- [ ] Replicas
> That's why maxmemory-clients is useful. It limits all clients together.
:::

## challenge: When is it closed?

:::challenge obuf-limit

## next: Clients that wait on purpose

Some clients don't read slowly. They wait, because they want to. The next lesson is about commands that wait for data.

## refs
- src: networking.c checkClientOutputBufferLimits | The hard and the soft limit
- src: networking.c closeClientOnOutputBufferLimitReached | Closes the connection
- src: networking.c evictClients | The biggest clients first
- src: redis.conf client-output-buffer-limit | The limits for each kind of client
- src: redis.conf maxmemory-clients | One limit for all clients
- doc: https://redis.io/docs/latest/develop/reference/clients/ | Limits for buffers and clients
- doc: https://redis.io/docs/latest/commands/client-no-evict/ | CLIENT NO-EVICT
