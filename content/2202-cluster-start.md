---
title: Start a small cluster
minutes: 12
summary: The smallest useful cluster has six servers, three primaries and one replica for each. One command of redis-cli shares the slots between them. If a primary stops, its replica takes over. If a primary and its replica both stop, the whole cluster normally stops answering.
versions: In Redis 8.12, a cluster server starts only if its second port is protected, or if you say that a firewall does it. Older versions start without that.
objectives:
- Start six servers and turn them into a cluster
- Read who has which slots
- Say what happens when one or two servers stop
concepts:
- Cluster
- Node
- Primary
- Replica
- Hash slot
- Failover
---
## problem: How many servers do I need?

You know that a cluster shares the slots between several primaries. So are two servers enough?

No. If one of two stops, the other one can't know who is broken: is it the other server, or its own network? A decision needs a [[majority]], so more than half. That's why you need at least **three primaries**.

And if a primary stops, somebody else must have its keys. So each primary gets a **replica**. That makes six servers.

Imagine a library with three rooms. Each room has its own part of the books, and each has a second librarian who knows the same books.

## concept: Four steps

1. **Start** six Redis servers with `cluster-enabled yes`. At first, each one is alone and has no slots.
2. **Introduce** them to each other.
3. **Share the slots** between three of them.
4. **Make the other three replicas.**

You could do steps 2 to 4 by hand. But `redis-cli --cluster create` does them all with one command.

A [[node]] is simply one server in the cluster. The word is used in most commands and texts.

## example: A cluster on your own computer

This is what we did with Redis 7.0.15. All six servers run on one computer, each with its own port and its own folder. The settings of the first one:

```text
port 7401
cluster-enabled yes
cluster-config-file nodes.conf
cluster-node-timeout 5000
```

**With Redis 8.12, add one more line,** or the server doesn't start:

```text
cluster-bus-port-protected-mode no
```

This is only for a test on your own computer. [A later lesson](/learn/cluster-bus) explains it.

As long as they don't know each other, they answer nothing:

```text
$ redis-cli -p 7401 SET a 1
(error) CLUSTERDOWN Hash slot not served
```

Now one command, and three seconds later the cluster was ready:

```bash
redis-cli --cluster create 127.0.0.1:7401 127.0.0.1:7402 127.0.0.1:7403 \
  127.0.0.1:7404 127.0.0.1:7405 127.0.0.1:7406 --cluster-replicas 1
```

```text
Master[0] -> Slots 0 - 5460
Master[1] -> Slots 5461 - 10922
Master[2] -> Slots 10923 - 16383
Adding replica 127.0.0.1:7405 to 127.0.0.1:7401
...
[OK] All 16384 slots covered.
```

`CLUSTER NODES` shows the whole cluster, from any server. Here are two of the six lines, without the long IDs:

```text
127.0.0.1:7402@17402  master  ... connected 5461-10922
127.0.0.1:7405@17405  slave   ... connected
```

The first number is the port for clients. The number after `@` is a second port, on which the servers talk to each other.

## visual: Stop a server

The lab has three primaries, A, B and C. Each has one replica: A1, B1 and C1.

:::lab cluster stop

1. Press "Save 10 keys". Then press "Stop A". Who has the slots of A now?
2. Press "Start A". What is A now?
3. Press "Stop A1" and then "Stop A". Look at "Cluster state". Press a key on server C. Does C answer?
4. Remove the tick at "Stop the whole cluster if one slot has no server". Press the same key again.

:::reveal What you should see
1. A1. The other two primaries have voted for it, and it is a primary now.
2. A replica of A1. It doesn't get its old job back.
3. No. C is fine, but it answers `CLUSTERDOWN The cluster is down`. Nobody has the slots of A and A1, and then the whole cluster stops. That's the normal setting.
4. Now C answers. Only the keys of A can't be read.
:::

## application: What is different from one server

A cluster looks almost like one big Redis. But not completely:

- **Commands with several keys** work only if all keys are in the same slot. For this you have [hash tags](/learn/cluster-slots).
- **There is only database 0.** `SELECT 1` gives an error.
- **Your program needs a cluster client.** Most libraries have one, but you have to choose it. In redis-py it's `RedisCluster` and not `Redis`.
- **Commands like `KEYS`, `SCAN` and `DBSIZE`** look at only one server. To count all keys, you ask each primary and add the numbers.
- **`redis-cli` needs `-c`,** so that it goes to the right server by itself.

On real computers, a primary and its replica must never share one computer. If it breaks, both are gone.

**Do you need a cluster at all?** Often not. If your data fits into one server, and one [[main thread]] is fast enough, use one primary with replicas and [Sentinel](/learn/sentinel-basics). It's much simpler.

:::note trap
A cluster server writes what it knows into the file `nodes.conf`. It isn't a file for your settings, and you should never change it by hand. If you copy it to another server, two servers have the same ID, and that causes strange errors. So every server needs its own folder.
:::

## internals: What the command really does

This part is for people who like to read code. You don't need it for the questions.

`redis-cli --cluster create` only sends normal commands to the servers. You can find them in `clusterManagerCommandCreate()`:

1. `CLUSTER ADDSLOTS` gives each primary its slots.
2. `CLUSTER SET-CONFIG-EPOCH` gives each server a different number.
3. `CLUSTER MEET` introduces them to the first server. Then the news spreads by itself.
4. `CLUSTER REPLICATE` turns three of them into replicas.

The servers don't have a leader or a central list. Each server keeps its own picture of the cluster.

## check: Check yourself

:::quiz
? Why does a cluster need at least three primaries?
- [ ] Because there are 16,384 slots
- [x] So that a majority is left when one of them stops
- [ ] Because each key is stored three times
> Two of three can still decide. One of two can't.
? A primary stops, and its replica is running. The settings are the normal ones. What happens?
- [ ] The whole cluster is down until somebody repairs it
- [x] After a short time, the replica takes over
- [ ] The keys are shared between the other primaries
> The other primaries vote, and the replica gets the slots.
? A cluster has three primaries with 1,000 keys each. What does DBSIZE say on one of them?
- [x] 1,000
- [ ] 3,000
- [ ] An error
> Each server knows only its own keys.
:::

## challenge: Set it up in the right order

:::challenge cluster-setup-steps

## next: Ask the wrong server

A client knows six addresses. How does it find out which one has its key? That's the next lesson.

## refs
- src: redis-cli.c clusterManagerCommandCreate | What the create command does
- src: redis.conf cluster-enabled | Turns the cluster mode on
- src: redis.conf cluster-require-full-coverage | Stop everything if a slot has no server
- src: redis.conf cluster-bus-port-protected-mode | Why 8.12 doesn't start without protection
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/scaling/ | Create and test a cluster
- doc: https://redis.io/docs/latest/commands/cluster-nodes/ | CLUSTER NODES
