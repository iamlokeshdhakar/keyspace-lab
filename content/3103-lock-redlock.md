---
title: Redlock and the arguments about it
minutes: 12
summary: Redlock asks five separate Redis servers for the same lock. Whoever gets at least three of them has it. So one broken server does no harm. But a jumping clock or a sleeping worker can still break it, and that's why people argue about it.
versions: DELEX came with Redis 8.4. The idea itself works with every version.
objectives:
- Follow the steps of Redlock, and calculate how long a lock counts
- Know three things that can break it
- Say what both sides of the argument agree on
concepts:
- Redlock
- Lock
- Lease
- Majority
- Fencing token
---
## problem: Everything depends on one server

Your lock is on one Redis server. If it's down, no worker gets a lock, and nothing works. If a replica takes over, [two workers can have the same lock](/learn/lock-basics).

Can you make a lock that survives the loss of a server?

## concept: Ask five, and three are enough

Imagine a club with five board members. For an important decision, three of them must sign. If one is ill, the club can still decide. And two opposite decisions can never both have three signatures, because there are only five people.

[[Redlock]] does the same with five Redis servers. They are completely separate. None is a copy of another. Three of five is a [[majority]].

1. Look at your clock.
2. Send `SET lock a81f NX PX 10000` to all five, with the same random text. Don't wait long for a server that doesn't answer.
3. Did at least three say `OK`? And is there still time left? Then you have the lock.
4. If not, delete it on all five, wait for a short random time, and try again.

## example: How long does the lock count?

Not for the full 10 seconds. Some time has passed while you were asking. And no two clocks run at the same speed, so take off a bit more:

```text
time of the lock                    10,000 ms
time for asking all servers        -   120 ms
allowance for different clocks     -   100 ms
                                   = 9,780 ms
```

After 9.78 seconds you must be finished. Don't count on the lock for one moment longer.

## visual: Break it in three ways

:::lab lock redlock

1. Press "A: take the lock", and read the calculation in the log.
2. Press "Reset". Press "Cut off" at servers 4 and 5, and then "A: take the lock". Is that possible with three servers? Now press "Connect" at both. Press "Clock jumps" at server 3, "Wait 1 second" three times, and "B: take the lock". Who has the lock?
3. Press "Reset". Do the same, but with "Restart" at server 3 instead of the clock. You don't have to wait here. Then press "Reset", choose "Waits until old locks are over", and do it again.
4. Press "Reset". Press "A: take the lock", "A: stand still", and "Wait 5 seconds" twice. Then press "B: take the lock", "A: go on" and "A: write". Did the five servers help?

:::reveal What you should see
1. 10,000 - 5 - 102 = 9,893 ms.
2. A gets 3 of 5, and that's enough. After the jump, server 3 thinks that the time is over. So B also gets three servers: 3, 4 and 5. Both think that they have the lock.
3. Server 3 has forgotten everything, so both have the lock again. If the server stays away for a while, B gets only 2 of 5.
4. No. A writes without a lock, just as with one server.
:::

## concept: What Redlock needs

Each of the three ways breaks one thing that Redlock relies on:

| It needs | If not | What helps |
|---|---|---|
| Clocks that run normally | A key ends too early | Correct clocks only slowly, never let them jump |
| Servers that remember | A lock is given out twice | After a crash, wait longer than the longest lock |
| A worker that stops in time | It writes without a lock | A [fencing token](/learn/lock-fencing) |

## concept: What is the argument about?

In 2016, Martin Kleppmann, who does research about such systems, wrote that Redlock isn't safe enough for important data. Salvatore Sanfilippo, who made Redis, answered. The documentation of Redis links to both texts. Here is the core of it:

**Against Redlock:** computers stand still, networks are slow, and clocks jump. It's rare, but it happens. A lock for important data must be right even then. And the random text can't help the storage, because it doesn't show who came later. If a simple lock is enough for you, take one server. If not, take a system that was made for this, together with a fencing token.

**For Redlock:** the time is measured after all servers were asked, so a slow network is noticed. A sleeping worker is a problem for *every* lock with an end, not only for Redlock. The clocks don't have to show the same time. They only have to run at nearly the same speed.

**Both agree** that a lock alone can't protect important data. The place where the data is stored has to help. The documentation of Redis now also recommends fencing tokens.

## application: So what do you take?

- **Two workers at once are only a waste of time:** one Redis server, `SET NX PX` and `DELEX`. Nearly all cases are like this.
- **The data is in a database:** let the database check it, with a version or a rule.
- **Each job should be done once:** [a group of workers on a stream](/learn/streams-groups) shares the jobs without any lock.
- **One server must be the boss of the others:** take a system that was made for it, such as etcd or ZooKeeper.

Redlock is somewhere in the middle: more work than one server, but still no guarantee for important data. If you use it, take one of the libraries from the documentation, and don't write it yourself.

## performance: The price of five servers

Each lock means five requests, and five more for giving it back. You send them all at the same time, so it isn't five times slower. But you have five servers to look after. And if a server doesn't answer, each worker first waits for it.

## internals: Each server has its own clock

This part is for people who like to read code. You don't need it for the questions.

The end of a key is a time of day, in milliseconds. `keyIsExpired()` compares it with `commandTimeSnapshot()`, and this comes from the normal clock of the computer. If somebody sets this clock 8 seconds ahead, all locks on this server end 8 seconds early. Four servers that are right can't know that.

## check: Check yourself

:::quiz
? A lock lasts 10 seconds. Asking the servers took 120 ms, and you allow 100 ms for the clocks. How long does it count?
- [ ] 10 seconds
- [x] 9.78 seconds
- [ ] 9.88 seconds
> 10,000 - 120 - 100 = 9,780 ms.
? A server crashes and comes back empty. How do you prevent that a lock is given out twice?
- [ ] Use seven servers
- [x] Let the server stay away until all old locks are over
- [ ] Make the locks last longer
> Then it can't forget a lock that still counts.
? What do both sides of the argument agree on?
- [ ] Redlock is safe for all data
- [ ] Clocks never jump
- [x] For important data, the storage has to help
> They don't agree on how likely the mistakes are.
:::

## challenge: Do they have the lock?

:::challenge redlock-valid

## next: Redis in real life

Now you know what Redis can do for your programs. The next module is about Redis itself: how to set it up, protect it, watch it and update it.

## refs
- src: db.c keyIsExpired | Each server asks its own clock
- src: server.c commandTimeSnapshot | The time that a command sees
- src: db.c delexCommand | Giving the lock back on each server
- doc: https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/ | Redlock, and links to both sides of the argument
- doc: https://redis.io/docs/latest/develop/data-types/streams/ | Sharing jobs without a lock
