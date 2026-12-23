---
title: Sharded Pub/Sub
minutes: 9
summary: In a cluster, a normal PUBLISH goes to every server, so more servers don't help. With SPUBLISH, a channel belongs to one slot, like a key, and the message stays with the servers of this slot. The listeners must then connect to the right server.
versions: SPUBLISH and SSUBSCRIBE came with Redis 7.0.
objectives:
- Calculate how many copies one message causes in a cluster
- Send a sharded channel to the right server
- Say when the normal PUBLISH is still the better choice
concepts:
- Pub/Sub
- Cluster
- Hash slot
- Shard
- Cluster bus
---
## problem: More servers, more work

A chat runs on a cluster with six servers and sends 10,000 messages in a second. It gets slow. So you double the cluster. Now it's even slower.

With keys, twice as many servers means half of the work for each. With `PUBLISH`, every server has to hear every message.

## concept: The letter to all offices

In a cluster, a listener may connect to any server. So the server that gets a `PUBLISH` doesn't know where the listeners are. It sends the message to all other servers, over [the cluster bus](/learn/cluster-bus).

It's like a company with twenty offices, where every letter is copied and sent to all twenty. Most of them throw it away, because the person doesn't work there.

**Sharded Pub/Sub** gives each channel one office. The name of the channel is treated like a key: it belongs to a [slot](/learn/cluster-slots), and the slot belongs to one primary and its replicas.

```redis
SSUBSCRIBE chat:{room7}
SPUBLISH chat:{room7} "hello"
```

If you ask the wrong server, the answer is `MOVED`, just like with a key. The message goes only to the replicas of this primary.

## example: Count the copies

Six servers: three primaries with one replica each. One message:

```text
PUBLISH    6 servers - 1 = 5 copies
SPUBLISH   1 replica     = 1 copy
```

Now you double the cluster to twelve servers:

```text
PUBLISH    12 - 1 = 11 copies
SPUBLISH            1 copy
```

At 10,000 messages in a second, that's 110,000 copies against 10,000. And with `SPUBLISH`, the channels also spread over all servers, so each has less to do.

## visual: How far does it travel?

:::lab messaging sharded

1. Look at "Copies for each message" with `PUBLISH`. Move "Primaries" from 3 to 12. What happens?
2. Press "SPUBLISH". If the answer is `MOVED`, change "Sent to" until it's right. How many copies are left?
3. Move "Primaries" again, and find the right server. Does the number of copies change?
4. Change the channel from `chat:{room7}` to `chat:{room9}`. Is it on the same server?

:::reveal What you should see
1. From 5 to 23 copies. More servers mean more work.
2. One: only the replica of this primary.
3. No, it stays one copy.
4. No, `room9` belongs to another server. So different rooms share the load.
:::

## application: Which one?

| Situation | Take |
|---|---|
| Many small channels, like chat rooms or games | `SPUBLISH` |
| One message that every server needs, like "load your settings again" | `PUBLISH` |
| You listen with patterns, like `chat:*` | `PUBLISH`. The sharded one has no patterns |
| No cluster | `PUBLISH`. There is nothing to save |
| The message must arrive | Neither of them. Take [a stream](/learn/streams-groups) |

**What it costs you:** a client that listens to 50 rooms may need a connection to every primary. And one giant room with a million listeners still lives on one slot. Then you have to divide it into several channels yourself.

:::note trap
The two kinds don't hear each other. If you send with `SPUBLISH chat`, nobody who used `SUBSCRIBE chat` gets it. So when you change from one to the other, first listen to both, then change the senders, and then stop listening to the old one.
:::

## concept: When a slot moves

If the slot of a channel [moves to another server](/learn/cluster-ask), its listeners are suddenly at the wrong place. The old server sends each of them a message, `sunsubscribe`, and is silent after that.

The client must notice this, find the new server, and listen there. What was sent in between is lost, as always with Pub/Sub. Good libraries do this. Test yours before you move slots.

## internals: One function, two ways

This part is for people who like to read code. You don't need it for the questions.

Both commands arrive at `clusterPropagatePublish()`. For a normal message, it calls `clusterBroadcastMessage()`, which writes to every server that it knows. For a sharded one, it goes only through the servers of its own shard.

`pubsubShardUnsubscribeAllChannelsInSlot()` says goodbye to the listeners when a slot moves away.

## check: Check yourself

:::quiz
? A cluster grows from 10 to 20 primaries, without replicas. How many copies does one PUBLISH cause now?
- [ ] 1
- [ ] 10
- [x] 19
> Every server but the one that got the message. Before, it was 9.
? A client listens with SUBSCRIBE news. Somebody sends SPUBLISH news hi. What does the client get?
- [ ] The message
- [x] Nothing
- [ ] The error MOVED
> Normal channels and sharded channels are separate, even with the same name.
? You move slots, and the slot of a chat room goes to another server. What must the client do?
- [ ] Nothing, the old server passes the messages on
- [x] Listen again at the new server
- [ ] Use a pattern
> It gets a message, sunsubscribe. After that, the old server sends nothing more.
:::

## challenge: What the cluster saves

:::challenge bus-savings

## next: Find things by what is in them

That was the last lesson about messages. In the next module you search in your data: by words, by numbers, and by meaning.

## refs
- src: cluster_legacy.c clusterPropagatePublish | To all, or only to the shard
- src: cluster_legacy.c clusterBroadcastMessage | Writes to every server
- src: pubsub.c pubsubShardUnsubscribeAllChannelsInSlot | When a slot moves
- doc: https://redis.io/docs/latest/develop/pubsub/ | Sharded Pub/Sub
- doc: https://redis.io/docs/latest/commands/spublish/ | SPUBLISH
