---
title: How a cluster decides where a key lives
minutes: 14
summary: A Redis Cluster is a group of Redis servers that share the keys between them. Every key belongs to one of 16,384 numbered slots, and every slot belongs to one server. The slot of a key never changes. So when you add a server, only some slots have to move. All other keys stay where they are.
objectives:
- Find the slot of a key, and the server that has it
- Explain why Redis puts slots between keys and servers
- Keep keys together with a hash tag, without putting too much on one server
concepts:
- Cluster
- Node
- Primary
- Hash slot
- Hash function
- Hash tag
---
## problem: Adding a fourth server

Your data has become too big for one server, so you share the keys between three. You need a rule that says which key goes where. A simple rule is this one: calculate a number from the name of the key, divide it by 3, and look at the rest. The rest is 0, 1 or 2, and this is the number of the server.

It works, until you add a fourth server. Now you have to divide by 4. Look what happens to twelve keys with the numbers 0 to 11:

| Number of the key | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Rest after dividing by 3 | 0 | 1 | 2 | 0 | 1 | 2 | 0 | 1 | 2 | 0 | 1 | 2 |
| Rest after dividing by 4 | 0 | 1 | 2 | 3 | 0 | 1 | 2 | 3 | 0 | 1 | 2 | 3 |

Only the first three keys stay on their server. The other nine, three quarters of them, now belong somewhere else. You would have to move most of your data, only because you added one server.

## concept: Slots between keys and servers

Redis Cluster has a better rule with two steps:

1. **From the key to a slot.** There are 16,384 [[slots|slot]], numbered from 0 to 16383. Redis calculates the slot from the name of the key. The number of slots never changes, so a key always has the same slot.
2. **From the slot to a server.** A table says which server has which slots. This table can change.

**Think of a post office with numbered boxes.** Your letter always goes into box 10778. Which worker empties box 10778 can change, but the number of the box doesn't.

A server in a cluster is also called a **node**. The slots are shared between the [[primaries|primary]]. Each primary can have [[replicas|replica]] with a copy of its keys.

With three primaries, the table can look like this:

| Server | Slots |
|---|---|
| A | 0 to 5460 |
| B | 5461 to 10922 |
| C | 10923 to 16383 |

**What happens when server D joins?** Every server should now have 16,384 / 4 = 4,096 slots. Until now, A, B and C had about 5,461 each. So each of them gives about 1,365 slots to D, with the keys in them. That is 4,096 slots, a quarter of all slots. The other three quarters stay where they are. You can't move less than that if all servers are to have the same share.

## example: Finding the slot of user:1

Redis uses a [[hash function]] with the name [[CRC16]]. It turns any text into a number between 0 and 65,535.

```text
CRC16 of "user:1"      = 27,162
27,162 divided by 16,384 = 1, and the rest is 10,778
```

So `user:1` is in slot 10778. In the table with three servers, this slot belongs to server B. You don't have to calculate it yourself. Any server in the cluster can tell you:

```redis
CLUSTER KEYSLOT user:1
```

The answer is `(integer) 10778`.

## visual: From the key to the slot to the server

:::lab cluster slots

1. Press "Save 10 keys". On which servers are the keys?
2. Press "Add a server". How many slots and keys does server D have?
3. Press "Share the slots equally". Read the newest line under "What happened". How many slots moved, and how many keys?
4. Press the key `user:2`, which is on server D now. What does the client learn? Press it a second time.

:::reveal What you should see
1. Two on A, five on B and three on C. With so few keys, the numbers are not equal. With many keys, each server gets about the same number.
2. None. A new server has no slots, so it holds no keys.
3. 4,096 slots moved, exactly a quarter. Two of the ten keys were in these slots. The other eight stayed where they were.
4. The client still has the old table, so it asks B. B answers `MOVED` and names D. Then the client corrects its table. The second time it asks D at once. [The lesson about MOVED](/learn/cluster-redirects) explains this in detail.
:::

## concept: Hash tags keep keys together

Some commands use several keys at once, for example `MGET`, which reads several keys. In a cluster, all these keys must be in the same slot. Otherwise you get an error:

```text
MGET user:42:profile user:42:cart
(error) CROSSSLOT Keys in request don't hash to the same slot
```

`user:42:profile` is in slot 9133 and `user:42:cart` is in slot 12984. The names look alike, but the slots are different.

You can change this with a **hash tag**: put braces around a part of the name. Then Redis calculates the slot only from the text between the first `{` and the next `}`:

```redis
SET {user:42}:profile "Ana"
SET {user:42}:cart "3 apples"
MGET {user:42}:profile {user:42}:cart
```

For both keys, Redis uses only `user:42`. So both are in slot 15880, and `MGET` works. The braces are a normal part of the name, so you have to write them every time.

If there is nothing between the braces, as in `{}:x`, Redis uses the whole name.

## experiment: Try a hash tag

Use the lab once more. Type `user:42:profile` in the box "Key" and look at the slot. Then type `user:42:cart`. Now try both names with braces around `user:42`.

:::lab cluster slots

:::reveal What you should see
Without braces you see slot 9133 and slot 12984. With braces you see slot 15880 for both keys, and the lab tells you that only the text between the braces counts.
:::

## application: Don't put too much in one slot

Imagine that you put `{shop}` into the name of every key, so that every command works. Now all your data is in one slot, and so on one server. The other servers have nothing to do. You pay for a cluster, but you have the memory and speed of one server.

A good tag has many different values, and none of them is used much more than the others. A user, an order or a visit is a good choice: `{user:42}`, `{order:9001}`.

**One big key can't be divided.** A [[sorted set]] with 50 million members is one key. It is in one slot on one server, however many servers you have. If it gets too big, you have to split it into several keys yourself.

## performance: What you give up with a cluster

- **Several keys at once:** commands, transactions and scripts can only use keys from one slot.
- **One database:** a normal Redis has 16 numbered databases by default. A cluster has only database 0.
- **Cleverer clients:** the [[client library]] must know the table of slots. Otherwise many requests go to the wrong server first.
- **No faster server:** each server still runs its commands on one [[main thread]]. The cluster is faster only because there are more servers.

## internals: Why exactly 16,384 slots?

The function `keyHashSlot()` calculates the slot. It keeps only the lowest 14 bits of the CRC16. This gives the same number as the rest after dividing by 16,384, because 2^14 = 16,384.

CRC16 can give 65,536 different numbers, so why are there not 65,536 slots? The servers of a cluster send each other short messages all the time, to say that they are alive. In each message, a server also says which slots it has. It uses one [[bit]] for each slot: 1 means "mine", 0 means "not mine".

```text
16,384 slots = 16,384 bits / 8 = 2,048 bytes = 2 KB in each message
65,536 slots = 65,536 bits / 8 = 8,192 bytes = 8 KB in each message
```

So fewer slots mean smaller messages. And a cluster is meant for up to about 1,000 servers. Even then, each of them still gets about 16 slots.

## check: Check yourself

:::quiz
? Which two keys are certainly in the same slot?
- [ ] user:42:cart and user:42:profile
- [x] {user:42}:cart and {user:42}:profile
- [ ] cart{42} and cart{43}
> Redis uses only the text between the braces. In the second pair, this text is the same: user:42.
? A cluster has three servers. You add a fourth and share the slots equally. How many slots move?
- [ ] None
- [x] About a quarter
- [ ] About three quarters
> The new server needs 16,384 / 4 = 4,096 slots. The others give them away, and everything else stays.
? A cluster gets new servers. What happens to the slot number of a key?
- [x] Nothing, it stays the same
- [ ] It is calculated again with the new number of servers
- [ ] It changes only if the key has no hash tag
> The slot depends only on the name of the key. What can change is the server that has this slot.
:::

## challenge: Put two keys into the same slot

:::challenge same-slot

## next: Try it yourself

Now you know the idea. In the next lesson you start a real cluster on your own computer, and you see what happens when one of its servers stops.

## refs
- src: cluster.h keyHashSlot | The slot of a key, with hash tags
- src: cluster.h CLUSTER_SLOTS | The number 16,384
- src: crc16.c crc16 | The hash function
- doc: https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/ | How Redis Cluster works, in detail
- doc: https://redis.io/docs/latest/commands/cluster-keyslot/ | CLUSTER KEYSLOT
