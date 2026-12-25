---
title: No free connections
minutes: 10
summary: Redis accepts 10,000 connections. If more programs want one, they get an error, although Redis has little to do. The cause is nearly always a pool that is too big, or a program that forgets to close its connections. Raising the limit seldom solves it.
versions: The same in Redis 7 and 8.
objectives:
- Add up how many connections your programs can open
- Tell pools that are too big from forgotten connections
- Choose the solution that lasts
concepts:
- Connection
- Connection pool
- File descriptor
- Multiplexing
---
## problem: More servers, more errors

More customers come, so the system starts more programs: 80 instead of 40. That should help. But now errors appear:

```text
ERR max number of clients reached
```

The commands that get through are quick. Redis isn't busy. It is full, like a parking lot in which nobody drives.

## concept: Two reasons for a full parking lot

**1. Too many reserved places.** Each program has a pool of 150 connections. 80 × 150 = 12,000. Redis accepts 10,000. The pools are too big, or there are too many of them.

**2. Cars that nobody picks up.** One program opens a connection for each task and never closes it. Every minute 20 more stay. After eight hours, 9,600 places are gone. This is called a connection leak.

Both show the same error. But the solutions are different, so you have to know which one it is.

| Question | Pools too big | Forgotten connections |
|---|---|---|
| Does `connected_clients` grow all the time? | No, it jumps when new programs start | Yes, slowly and steadily |
| `CLIENT LIST`: how long are they quiet (`idle`)? | Mostly short | Many for hours |
| `CLIENT LIST`: which `name`? | All programs | Mostly the same one |

## visual: Who has all the connections?

:::lab incident connections

1. Press `INFO clients` and then `CLIENT LIST`. Look at `name` and `idle`. Which of the two reasons is it?
2. Choose the cause. As the fix, choose `CONFIG SET maxclients 20000`. Read the answer.
3. Press "Next incident". Find out what it is this time, and choose the right fix.
4. Press "Next incident" again. This time choose "Give each program a pool of 40 connections".

:::reveal What you should see
1. Forgotten connections. Those of `report-job` have been quiet for about 14 hours.
2. An error. The operating system doesn't allow this process to have more connections.
3. Now the pools are too big. There is no `report-job`, and nobody has been quiet for long. Smaller pools solve it.
4. It helps, but only for a while. The program still forgets connections, and in about two hours the limit is reached again.
:::

## example: Do the calculation first

Count everything that opens connections, with the biggest size of each pool:

| Who | How many | Connections |
|---|---|---|
| Web programs | 80 × 40 | 3,200 |
| Workers that wait in `BLPOP` | 60 × 1 | 60 |
| Nightly jobs | 5 × 10 | 50 |
| Watching and replicas | | 10 |
| **Together** | | **3,320** |

Now add the busiest case. During an update, old and new programs run at the same time. So count the web programs twice: 6,520. That still fits below 10,000.

How big should one pool be? [Module 16](/learn/net-connections) shows the calculation. Mostly 5 to 10 are enough.

## application: What to do

**At once:**

- `CLIENT LIST` shows who it is. Give your connections names, so that you can read this list.
- `CONFIG SET timeout 300` closes connections that are quiet for 5 minutes. It never closes clients that wait in `BLPOP`, listen to a channel, or are replicas.

**For good:**

- Make the pools smaller. Or use a library that shares one connection, which is called [[multiplexing]].
- Repair the program that forgets connections. Mostly the reason is an error in the middle, and the line that gives the connection back is never reached.
- Set an alarm when `connected_clients` passes 80% of `maxclients`, and when `rejected_connections` grows.

:::note trap
Set `timeout` higher than the time after which your own pools close quiet connections. Otherwise Redis closes a connection that the pool still wants to use, and the next command fails.
:::

## performance: The rush after a restart

When Redis restarts, all programs connect again at the same moment. 3,000 new connections, each with [[TLS]] and a password, are a lot of work. Some programs give up and try again at once, and that makes it worse.

So let your programs wait a bit longer after each failed try, and add some chance: 0.1 seconds, 0.2, 0.4 and so on. Most libraries can do this.

## internals: Redis says no very early

This part is for people who like to read code. You don't need it for the questions.

- `acceptCommonHandler()` in `networking.c` compares the number of clients with `maxclients` before it makes a client. It sends the error, closes the connection, and adds 1 to `rejected_connections`.
- Each connection needs a [[file descriptor]] from the operating system. `adjustOpenFilesLimit()` in `server.c` asks for `maxclients` plus 32 at the start. If it gets fewer, Redis lowers `maxclients` and writes a warning into its log.
- So before you raise `maxclients`, raise the limit of the operating system (`ulimit -n`, or `LimitNOFILE` in systemd).

## check: Check yourself

:::quiz
? connected_clients grows by 20 every minute, day and night. What is it?
- [ ] More visitors
- [x] A program that opens connections and doesn't close them
- [ ] A pool that is too big
> A pool stops growing when it reaches its size. Only forgotten connections grow without an end.
? Why is a higher maxclients seldom the solution?
- [x] The cause stays, and later the new limit is reached too
- [ ] Redis can't handle more than 10,000
- [ ] It makes every command slower
> With forgotten connections, you only win some hours. With pools that are too big, you keep thousands of useless connections.
? timeout is 300. Which client does Redis still not close after an hour without a command?
- [ ] A web program with a quiet pool
- [ ] A forgotten connection
- [x] A worker that waits in BLPOP
> It isn't forgotten, it's waiting for work. Redis knows the difference.
:::

## challenge: Add them up

:::challenge connections-in-update

## next: When everything is too much

Next come the cases where Redis really has too much to do: long scripts, heavy commands and a full network.

## refs
- src: networking.c acceptCommonHandler | Says no before a client exists
- src: server.c adjustOpenFilesLimit | Asks for file descriptors
- src: timeout.c clientsCronHandleTimeout | Closes quiet connections
- src: redis.conf maxclients | The limit
- doc: https://redis.io/docs/latest/develop/reference/clients/ | How Redis handles clients
- doc: https://redis.io/docs/latest/commands/client-list/ | CLIENT LIST
