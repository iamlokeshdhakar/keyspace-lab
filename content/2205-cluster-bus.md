---
title: How the servers talk to each other
minutes: 11
summary: A cluster has no leader and no central list. Every server talks to every other one on a second port, the cluster bus. With each short message it also mentions a few servers that it knows. So news spreads like gossip. This port has no password, so you have to protect it.
versions: In Redis 8.12, a cluster server doesn't start with an open bus, unless you allow it. Older versions start, and at most write a warning.
objectives:
- Explain how a server hears of others that nobody introduced to it
- Say what is in the messages, and how often they are sent
- Protect the second port
concepts:
- Cluster
- Cluster bus
- Gossip
- Node
- Hash slot
---
## problem: Nobody is in charge

A cluster of 60 servers has no boss. There is no list on a central computer. But each server knows all the others and knows who has which slot. And you introduced each new one to only one other server.

So how did the rest find out?

## concept: Like news in a village

In a village, nobody has to visit every house to tell the news. Two people meet, and each one mentions what they have heard. A few hours later, everybody knows.

The servers of a cluster do the same. This is really called **[[gossip]]**:

- Every server listens on a second port, the **[[cluster bus]]**. It's the normal port plus 10,000. So for port 6379 it's 16379.
- All the time, the servers send each other short messages: `PING`, "are you there?", and `PONG`, "yes".
- In each message, a server says who it is and which slots it has. And it mentions **a few others** that it knows.

Whoever hears of an unknown server this way connects to it. So one introduction is enough:

```redis
CLUSTER MEET 10.0.0.7 6379
```

## example: How much talk is that?

In our test cluster with six servers, one of them sent about 2 `PING` messages in a second and answered about 2. That's almost nothing.

How big is one message? Its first part always has 2,256 bytes. Of these, 2,048 are the list of slots, with one [[bit]] for each of the 16,384. Each server that is mentioned needs 104 bytes more. A message mentions a tenth of all servers, but at least three.

| Servers in the cluster | Mentioned | One message |
|---|---|---|
| 6 | 3 | 2,568 bytes |
| 100 | 10 | 3,296 bytes |
| 1,000 | 100 | 12,656 bytes |

With 1,000 servers, each one sends more than a hundred of these in a second. That's one reason why about 1,000 is the limit for a cluster.

## visual: Introduce a few, and wait

Each row of the table is what one server knows. With six servers, there are 30 fields to fill.

:::lab gossip meet

1. Press "CLUSTER MEET" once and then "1 second later". Who knows whom?
2. Now let N2 know about N3: choose them at "Tell server" and "about server", press "CLUSTER MEET", and then "1 second later". How does N1 hear of N3?
3. Press "Reset". Press "Introduce all, in a chain" and then "1 second later" until all know each other. How long did it take?
4. Press "Reset". Set "Others named in each message" to 0, and do the same.

:::reveal What you should see
1. Only N1 and N2 know each other. Nobody else has heard of it.
2. N2 mentions N3 in its next message to N1. So one more introduction was enough for three servers.
3. After 3 seconds, all 30 fields are full, with only 5 introductions.
4. Nothing spreads. Each server knows only its neighbors, for ever.
:::

## application: Lock this door

The cluster bus **has no password.** Whoever can reach this port can say `MEET` and becomes a member of your cluster. Then they can even claim slots. The passwords of Redis protect only the port for clients.

So Redis 8.12 doesn't start a cluster server until you have decided what to do:

| Setting | What it means |
|---|---|
| `tls-cluster yes` | The servers show each other certificates. Everything is encrypted |
| `cluster-bus-port-protected-mode no` | "I know. A firewall protects this port" |

In every version: nobody but the servers of the cluster should reach the second port.

:::note trap
Often a firewall opens port 6379 between the servers, and somebody forgets port 16379. Then `CLUSTER MEET` answers `OK`, but the servers never find each other. If this happens to you, look at the second port first.
:::

## performance: What else uses the bus

A normal `PUBLISH` sends its message to **all** servers of the cluster, even if nobody listens there. With many servers and many messages, this can become the biggest load on the bus. Since Redis 7 there is `SPUBLISH`, which sends a message only to the servers of one slot.

## internals: Who gets a message, and when?

This part is for people who like to read code. You don't need it for the questions.

- `clusterCron()` runs ten times in a second. Once in a second, it looks at five random servers and sends a `PING` to the one that it hasn't heard from for the longest time.
- It also asks every server that has been quiet for more than half of `cluster-node-timeout`. So nobody is forgotten.
- `clusterSendPing()` chooses whom to mention. Servers that it thinks are down are always added.
- `clusterProcessGossipSection()` reads the news. But it believes only servers that it already knows. Otherwise two clusters could grow together by mistake.

Nobody waits for gossip when it's important. If the slots of a server change, it sends a `PONG` to everybody at once.

## check: Check yourself

:::quiz
? Servers A to E are a cluster. You run CLUSTER MEET on A with the address of F. How do B to E hear of F?
- [ ] You have to run the command on each of them
- [x] A mentions F in its next messages
- [ ] F reads a central list
> They trust A, so they believe it and connect to F.
? Port 6379 is open between all servers, but port 16379 is blocked. What happens?
- [ ] Everything works, it's just slower
- [x] The servers can't form a cluster
- [ ] Only the replicas are missing
> All messages between the servers go through the second port.
? Your cluster has a password for clients, and the second port can be reached from the internet. Is that safe?
- [ ] Yes, the password counts for both ports
- [ ] Yes, nobody understands this protocol
- [x] No, the bus never asks for the password
> Use TLS for the bus or a firewall, better both.
:::

## challenge: How big is one message?

:::challenge bus-packet

## next: Move slots in one go

You have seen a slot move key by key. The last lesson of this module moves whole ranges of slots, and the clients hardly notice it.

## refs
- src: cluster_legacy.c clusterCron | Who gets a PING, and when
- src: cluster_legacy.c clusterSendPing | Whom a message mentions
- src: cluster_legacy.c clusterProcessGossipSection | Who is believed
- src: redis.conf cluster-bus-port-protected-mode | The check since 8.12
- doc: https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/ | PING, PONG and gossip
- doc: https://redis.io/docs/latest/commands/cluster-meet/ | CLUSTER MEET
