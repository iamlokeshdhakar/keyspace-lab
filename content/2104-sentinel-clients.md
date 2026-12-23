---
title: How programs find the new primary
minutes: 9
summary: After a failover, the primary has another address. A program with a fixed address in its settings stays broken. A program that supports Sentinel asks a Sentinel for the address, connects, and checks with ROLE that it is the right server. It does this again after every broken connection.
versions: The same in every version.
objectives:
- Name the three steps of finding the primary
- Say when a program has to ask again
- Test whether your program really follows a failover
concepts:
- Sentinel
- Failover
- Connection pool
- Primary
- Replica
---
## problem: Everything is repaired, and the shop is still broken

The failover worked. After 7 seconds there was a new primary. But the shop shows errors for two hours, until somebody restarts it.

In its settings there was this line:

```text
REDIS_URL=redis://10.0.0.1:6379
```

This is the address of the old primary. Nobody told the shop about the new one.

## concept: Ask, connect, check

Think of a doctor's practice that has moved. You don't call the old number again and again. You ask the information desk.

A program that supports Sentinel has two things in its settings: the addresses of the Sentinels, and the name `shop`. Then it does this:

1. **Ask.** It asks the first Sentinel that answers: "Where is the primary of `shop`?"
2. **Connect** to this address.
3. **Check.** It sends `ROLE`. If the answer is `master`, everything is fine. If not, the Sentinel didn't know the news yet. The program waits a moment and begins again with step 1.

It does this at the start, **and again after every broken connection.** That is the important part.

## example: In your program

Nearly every library can do this. In Python with redis-py:

```python
from redis.sentinel import Sentinel

sentinels = Sentinel([("10.0.0.1", 26379), ("10.0.0.2", 26379), ("10.0.0.3", 26379)],
                     socket_timeout=0.3)
shop = sentinels.master_for("shop")       # writes, and reads that must be new
copy = sentinels.slave_for("shop")        # reads that may be a moment old

shop.set("price:17", 20)
```

We let this program make changes and stopped the primary. After the first error it got more errors for 6.3 seconds. Then it worked again by itself, with the new primary.

What it asks the Sentinel is a normal command. You can try it yourself:

```text
$ redis-cli -p 26379 SENTINEL GET-MASTER-ADDR-BY-NAME shop
1) "10.0.0.2"
2) "6379"
```

## visual: Step by step

:::lab sentinel client

1. Press the first button three times, until the program is connected. Press "Send a SET".
2. Press "Failover to server B", and "Send a SET" again. Then press the first button until it's connected.
3. Press "Reset". Connect again, and this time press "Failover, and one Sentinel is late". Send a `SET`, and go on with the first button. Now press "Server A comes back", and go on.
4. Choose "The address of server A" and do step 2 again.

:::reveal What you should see
1. Ask, connect, check. Then `SET` works.
2. The `SET` fails, because the connection is broken. The program asks again and finds server B.
3. The late Sentinel still names server A. While A is broken, connecting fails. When A is back, `ROLE` says `slave`. So the program doesn't fall for it. After "The late Sentinel hears the news", it finds B.
4. The program tries server A again and again. When A comes back, every `SET` gets the error `READONLY`.
:::

## concept: What about the requests in between?

For some seconds there is no primary. Nobody can change that. Your program has to decide what it does with a request in this time:

- **Try again** after a short time: 0.1 seconds, then 0.2, then 0.4. This is right for most changes.
- **Do it without Redis.** If Redis is only a cache, read from the database.
- **Say it honestly:** "Please try again in a moment." That's better than a page that hangs.

Be careful with `INCR` and similar commands. If the connection breaks before the answer comes, you don't know whether the change was made. If you send it again, it may count twice.

## application: A checklist for your program

- **Write down all Sentinels,** not only one. The first may be on the computer that just broke.
- **Set short time limits,** for example 0.3 seconds for asking a Sentinel. Otherwise the program waits a minute for a dead computer.
- **Look at your [[connection pool]].** All its connections must be thrown away after a failover, not just the one with the error. Good libraries do this.
- **Test it.** Start `SENTINEL FAILOVER shop` while the program runs, and watch it.

:::note trap
Some teams use an address that moves, or a load balancer in front of Redis. That works too. But then something else has to find out who the primary is, and it needs time for that. Test this just the same.
:::

## internals: Messages about the news

This part is for people who like to read code. You don't need it for the questions.

Sentinels also send messages to channels. `+switch-master` holds the old and the new address. Some libraries listen to it and react a bit sooner. `sentinelEvent()` in `sentinel.c` sends these messages.

But a message can get lost. So it only helps in addition. The three steps are still needed.

When a Sentinel changes the role of a server, it also cuts off all its clients with `CLIENT KILL`. This is the real signal: a broken connection means "ask again".

## check: Check yourself

:::quiz
? When does a program have to ask a Sentinel?
- [ ] Only at the start
- [ ] Before every command
- [x] Every time it has to connect
> As long as the connection holds, the server is the right one. Sentinel cuts it off when the role changes.
? Why does the program send ROLE after it has connected?
- [x] The Sentinel may not know the newest news yet
- [ ] To log in
- [ ] To see how full the memory is
> Right after a failover, a Sentinel can still name the old primary.
? INCR gives an error, because the connection broke. Was the number changed?
- [ ] Yes, always
- [ ] No, never
- [x] You can't know
> The command may have run before the connection broke. Only the answer got lost.
:::

## challenge: Will it follow?

:::challenge client-follows

## next: What if the old primary is alive?

Until now, the old primary was really broken. In the next lesson it's perfectly fine, but on the wrong side of a broken network.

## refs
- src: sentinel.c sentinelEvent | Messages about everything that happens
- src: sentinel.c sentinelSendSlaveOf | Cuts the clients off, too
- src: replication.c roleCommand | The answer to ROLE
- doc: https://redis.io/docs/latest/develop/reference/sentinel-clients/ | Rules for programs that use Sentinel
- doc: https://redis.io/docs/latest/commands/role/ | ROLE
