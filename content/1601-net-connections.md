---
title: Pools and shared connections
minutes: 11
summary: A program can open a connection for each command, borrow one from a pool, or send everything over one shared connection. A pool of a few connections is enough for most programs. A shared connection needs even fewer, but a big answer or a waiting command stops everything behind it.
versions: Everything on this page works the same in Redis 7 and 8.
objectives:
- Compare the three ways to use connections
- Calculate how many connections a program needs
- Say when a shared connection is a bad idea
concepts:
- Connection
- Connection pool
- Multiplexing
- Latency
- Round trip
---
## problem: 200 connections, and one is busy

A program sends 2,000 commands to Redis in a second. Somebody gave it a pool of 200 connections, "to be safe". There are 60 copies of this program. That makes 12,000 connections, and Redis accepts only 10,000.

How many connections does this program really need?

In Module 3 you saw [how a connection begins and ends](/learn/client-connections). This lesson is about using connections well.

## concept: Three ways to use a connection

Think of a company with one phone number for orders.

1. **A new connection for each command.** You dial, say one sentence and hang up. Then you dial again.
2. **A pool.** The company has a few phones with an open line. Whoever needs one takes it, and gives it back afterwards. This is a [[connection pool]].
3. **One shared connection.** There is one open line, and everybody passes notes to one person, who reads them out one after another. This is called [[multiplexing]].

| Way | Good | Bad |
|---|---|---|
| New for each command | Very simple | Each command waits for two trips instead of one |
| Pool | Commands don't disturb each other | You have to choose a size |
| Shared | Very few connections, and many commands travel together | One big answer stops all answers behind it |

Your client library usually decides between the second and the third way. redis-py, go-redis and Jedis use a pool. StackExchange.Redis shares one connection. Lettuce can do both.

## example: How many are busy?

A connection is busy from the moment you send a command until you have the answer. So you multiply two numbers:

```text
commands in a second × time for one command = busy connections

2,000 × 0.0005 s = 1
```

On average, only one connection is busy. The command needs 0.5 ms, and that is 0.0005 seconds.

But commands don't arrive at even times. Sometimes three come at the same moment, and then nothing for a while. So you need a few more than the average. For this program, 5 to 10 are plenty.

With 60 copies and pools of 10, Redis holds 600 connections instead of 12,000.

## visual: Make the pool too small and too big

:::lab network pool

1. There are 100 copies of the program, and each has 50 connections. How many of them are busy?
2. Set the pool to 1, then to 2 and then to 3. Look at the time for one command.
3. Set the pool to 150. What does Redis do?
4. Choose "A new connection for each command", and then "One shared connection".

:::reveal What you should see
1. Only 1.0 of the 50. The other 49 do nothing.
2. With 1, the line of waiting commands never ends. With 2, a command needs 0.69 ms, because it sometimes waits. With 3 it is 0.53 ms, and more connections hardly help.
3. 150 connections in 100 copies are 15,000. Redis refuses 5,000 of them.
4. A new connection doubles the time for each command. With one shared connection, Redis holds only 100 connections in total.
:::

:::note simulation
The lab calculates these times with a formula for waiting lines. It expects that commands arrive at random moments. Your real program can have stronger peaks, so give it a bit more room.
:::

## concept: How one connection can serve everybody

On one connection, Redis answers in the same order in which the commands arrived. So a library doesn't have to wait. It sends the commands of all users one behind the other, and keeps a list: the first answer is for Ana, the second for Ben, and so on.

This has a price. The answers come in order, so a slow one stops all the others behind it. Three things don't belong on a shared connection:

- **Commands that wait,** such as `BLPOP`. All other commands would wait too.
- **Very big answers,** for example 50 MB. The small answers behind it arrive late.
- **`WATCH`.** It belongs to the whole connection, so different users would disturb each other.

Give these commands connections of their own.

## application: Choose the size

- **Start small.** A pool of 5 to 10 connections for each copy of your program is a good beginning.
- **Look at the waiting time.** Most libraries tell you how long a request waited for a connection. If it is often more than zero, make the pool bigger.
- **Count all copies.** Multiply the size by all running copies. Do this again before you add servers.
- **Set a time limit.** Tell the pool how long a request may wait for a connection. An error after one second is better than a request that hangs for a minute.
- **A small script** doesn't need a pool. One connection is enough.

:::note trap
Many slow commands can look like a pool that is too small. A bigger pool then sends even more work to a server that is already too busy. First check how long the commands take.
:::

## internals: What a quiet connection costs

This part is for people who like to read code. You don't need it for the questions.

- `createClient()` in `networking.c` makes the record for a client. It starts with a reply buffer of 16 KB.
- If a client is quiet, `clientsCronResizeOutputBuffer()` makes this buffer smaller, down to 1 KB.
- In Redis 8, a client without unfinished commands has no query buffer of its own. It uses one that all clients share, in `readQueryFromClient()`.

So a quiet connection costs only a few KB in Redis. The operating system needs some more memory for it. Thousands of quiet connections are not a disaster, but they use up places below `maxclients`.

## check: Check yourself

:::quiz
? A program sends 4,000 commands in a second. Each needs 1 ms. How many connections are busy on average?
- [ ] 1
- [x] 4
- [ ] 4,000
> 4,000 × 0.001 seconds = 4. Give the pool a few more than that, because commands don't arrive at even times.
? Why shouldn't BLPOP use a shared connection?
- [ ] Redis refuses BLPOP there
- [x] The answers come in order, so everything behind it would wait too
- [ ] BLPOP needs RESP3
> A command that waits for 30 seconds would stop all other users of this connection for 30 seconds.
? The pool has 200 connections and one is busy on average. What should you do?
- [x] Make the pool smaller
- [ ] Raise maxclients
- [ ] Open a new connection for each command
> The 199 others only use up places. A pool of 5 to 10 does the same work.
:::

## challenge: Size a pool

:::challenge pool-size

## next: Stop waiting for each answer

Even with a perfect pool, a command still needs one trip to Redis and back. The next lesson sends many commands in one trip.

## refs
- src: networking.c createClient | What Redis makes for a new client
- src: server.c clientsCronResizeOutputBuffer | A quiet client gets a smaller buffer
- src: networking.c readQueryFromClient | The shared query buffer
- doc: https://redis.io/docs/latest/develop/clients/pools-and-muxing/ | Connection pools and multiplexing
- doc: https://redis.io/docs/latest/develop/reference/clients/ | How Redis handles clients
