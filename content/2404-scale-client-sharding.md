---
title: Share the keys without a cluster
minutes: 11
summary: Your program can share the keys between several simple servers by itself. The servers know nothing of each other. If you divide by the number of servers, a new server moves most of the keys. A hash ring or fixed slots move only a few. But nobody helps you with moving the data, and every program needs connections to every server.
versions: The same in every version.
objectives:
- Explain client-side sharding, and when it is enough
- Say why a hash ring is better than dividing
- Add up the connections that every new server costs
concepts:
- Shard
- Hash function
- Hash slot
- Connection pool
- Cluster
---
## problem: Before there was a cluster

Two caches with 30 GB each, and your data is 50 GB. Do you really need a cluster with six servers for that?

There is an older way: **your program decides itself** which key goes where. The two servers are normal Redis servers. They don't even know that the other one exists.

This is called **client-side sharding**. Many caches work like this.

## concept: Three rules for choosing a server

Imagine that you put letters into boxes.

1. **Divide and take the rest.** Turn the name into a number, divide it by the number of servers, and take the rest. This is simple. But with one more server, almost every key gets another number.
2. **A ring.** Draw a circle, and put each server on it at many places. A key goes to the next server on the circle. A new server takes only the keys just before its places. All others stay. This is called *consistent hashing*.
3. **Fixed slots.** Like Redis Cluster: the slot of a key never changes, and only some slots get a new server.

## example: How many keys move?

We calculated it for 1,000 keys with the names `user:1` to `user:1000`:

| Rule | From 4 to 5 servers | From 9 to 10 servers |
|---|---|---|
| Divide and take the rest | 793 keys move | 894 |
| A ring | 207 | 86 |
| Fixed slots | 203 | 100 |
| The fewest possible, about | 200 | 100 |

For a cache, "move" means: the key isn't found any more, and the program asks the database. With the first rule, one new server empties four fifths of your cache at once. That can be [a cache avalanche](/learn/problem-avalanche).

## visual: Add a server

:::lab growth share

1. Look at "Keys that move for server 5". Then choose "A ring", and then "Slots, as in a cluster".
2. Which rule shares the keys more evenly? Compare the bars.
3. Set "Number of servers" to 10, "Copies of the program" to 200 and "Connections to each server" to 50. How many connections does each server have?
4. Now add more servers. Does the number of connections on each server get smaller?

:::reveal What you should see
1. 793, 207 and 203.
2. All three are fairly even. The ring is a little less even than the slots.
3. 10,000. That's exactly the normal limit of Redis, `maxclients`.
4. No. Every program needs connections to **every** server. Only the number for each program grows.
:::

## concept: More servers, more connections

This surprises many teams. A second server doesn't halve the connections. Each copy of your program needs a [[connection pool]] for each server.

```text
on each server:        copies of the program x connections in a pool
in each program:       servers x connections in a pool
```

It's the same in a cluster. So make the pools smaller when you add servers. Each server gets only a part of the commands, so it needs fewer connections. If this isn't enough, put a **proxy** in between: a small program that shares a few connections among many.

## application: When is this enough?

**Good for:**

- a **cache**. If keys get lost when you add a server, the database helps.
- data with **clear borders**: the sessions on one server, the search on another. This isn't even sharding. It's just two servers for two jobs, and it's often the best first step.

**Not good for** data that you may not lose:

- Nobody moves the keys for you. In a cluster, one command does it, while everything goes on.
- Nobody replaces a broken server. You need a replica and [Sentinel](/learn/sentinel-basics) for each one.
- Every program must use exactly the same rule. If one of them uses another version of the library, it looks for its keys on the wrong server.

| | Your program shares | Redis Cluster |
|---|---|---|
| Servers | Two are enough | At least six |
| Moving keys | You do it, or they are lost | One command |
| A server breaks | Sentinel, or you | The cluster repairs itself |
| Database 1, 2, 3 | Possible | Not possible |

:::note trap
If a server is down, never just "skip" it and send its keys to the next one. When it comes back, it still has the old values. Then your program reads a price from yesterday.
:::

## internals: What the libraries do

This part is for people who like to read code. You don't need it for the questions.

Redis itself has no code for this. It happens only in the libraries. Jedis, for example, had `JedisSharding`, and many libraries for PHP and Ruby have a ring too. The number of places for each server matters. With only one place for each, some servers get far more keys than others. That's why the lab uses 160.

`redis-benchmark` and `redis-cli --cluster` don't know anything about such a group of servers either.

## check: Check yourself

:::quiz
? You have 4 caches and use "divide and take the rest". You add a fifth. What happens?
- [ ] About a fifth of the keys isn't found any more
- [x] About four fifths of the keys aren't found any more
- [ ] Nothing, Redis moves the keys
> Almost every key gets another number. The database has to load them all again.
? 100 copies of your program have pools of 20 connections. You go from 2 to 4 servers. How many connections does each server have?
- [ ] 1,000
- [x] 2,000, as before
- [ ] 4,000
> 100 x 20 = 2,000 on each server. Each program has 80 now, and not 40.
? For which data is sharing in the program a good choice?
- [x] A cache in front of a database
- [ ] The balances of a bank
- [ ] The only copy of all orders
> If something gets lost on the way, the database still has it.
:::

## challenge: Add up the connections

:::challenge pool-sum

## next: When nothing of this helps

You add server after server, and one of them is still red. The last lesson of this module is about this case.

## refs
- src: networking.c acceptCommonHandler | Counts the connections, up to maxclients
- src: redis.conf maxclients | 10,000 connections
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/ | The cluster as the usual way
- doc: https://redis.io/docs/latest/develop/clients/pools-and-muxing/ | Pools and shared connections
