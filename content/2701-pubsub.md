---
title: Pub/Sub and its limits
minutes: 11
summary: With PUBLISH you send a message to a channel, and everybody who listens at that moment gets it. Redis keeps nothing. Whoever is away for one second never hears it. So Pub/Sub is good for news that may get lost, and bad for work that must be done.
objectives:
- Send and receive messages on a channel
- Say who gets a message, and who doesn't
- Choose between Pub/Sub, a list and a stream
concepts:
- Pub/Sub
- Output buffer
- Stream
- Client
---
## problem: Tell everybody, now

The price of an article changes. Forty servers have a copy of the old price in their memory, and each of them should throw it away.

They could ask Redis every second: "Is there something new?" That's 40 questions in a second, and nearly always the answer is no. It would be better if Redis told them.

## concept: An announcement at the station

Pub/Sub works like the loudspeaker at a station. "The train to Pune leaves from platform 4." Everybody who stands there hears it. Whoever comes a minute later doesn't. And the loudspeaker doesn't remember what it said.

In Redis it looks like this:

1. A client listens to a **channel**: `SUBSCRIBE prices`. It keeps its connection open.
2. Another one sends: `PUBLISH prices "article 7"`.
3. Redis gives the message to everybody who is listening, and forgets it.

With `PSUBSCRIBE pri*`, a client listens to all channels whose names fit a pattern.

A channel isn't a key. It has no value and no expiry. You don't create it, and you don't delete it.

## example: Two listeners on a real server

```text
> SUBSCRIBE orders          (client 1)
> PSUBSCRIBE ord*           (client 2)

> PUBLISH orders "order 7"  (client 3)
(integer) 2
```

The answer is the number of copies that Redis has given out. Client 1 gets `message orders "order 7"`. Client 2 gets `pmessage`, and it's also told which pattern fitted.

Then both go away:

```text
> PUBLISH orders "order 8"
(integer) 0
```

**Zero means: nobody has heard it, and it's gone.** This isn't an error, so many programs never notice it.

## visual: Miss a message

:::lab messaging pubsub

1. Press "PUBLISH". Three clients are listening, but the answer is 4. Who got two copies, and why?
2. Press "Disconnect" on `mail`. Publish once, and press "Reconnect". What has it missed?
3. Do the same with the stream reader below. What is different?
4. Choose the channel `news` and publish. What does the answer tell you?

:::reveal What you should see
1. `both` listens to the channel and also to the pattern `ord*`. So it gets every message twice.
2. The message is missing in "Got", and it will never come.
3. The reader asks for everything after the last entry that it knows, and gets what it missed.
4. 0. Nobody listens to `news`.
:::

## concept: The slow listener

What if a listener reads too slowly? The messages wait in the memory of Redis, in the [output buffer](/learn/net-buffers) of this client. So that the memory doesn't fill up, there is a limit:

```text
client-output-buffer-limit pubsub 32mb 8mb 60
```

- At **32 MB**, Redis closes the connection at once.
- At more than **8 MB** for **60 seconds**, too.

Everything that was waiting is lost then.

:::lab messaging pubsub

1. Choose 1,024 KB. Press "Stop reading" on `mail`. Press "PUBLISH 10 times", and then "Wait 30 s" three times. Who ends the connection?
2. Reconnect `mail`, let it stop reading again, and press "PUBLISH 10 times" four times, without waiting. Which limit was it now?

:::reveal What you should see
1. Redis. There were 10 MB waiting, for more than 60 seconds.
2. The hard limit of 32 MB. This time nobody waited.
:::

:::note trap
Many client libraries reconnect without saying so. The program goes on running, and nobody notices the hole in the messages. So write it into the log when the connection was lost.
:::

## application: What it's good for

| You want | Take |
|---|---|
| Tell everybody who is online: "Ana is typing" | Pub/Sub |
| Tell servers to throw away an old copy | Pub/Sub, and a TTL on the copy, in case a message is lost |
| Each order must be worked on, once | A list, or [a stream with a group](/learn/streams-groups) |
| Several teams need all orders, also later | A stream |

Two mistakes are common:

- **Work on a channel.** At each restart of your program, some orders get lost.
- **Ten workers on one channel.** They don't share the work. All ten get every message, and do the same work ten times.

## performance: Copies cost

A message of 1 KB to 5,000 listeners is 5 MB on the network. And with each `PUBLISH`, Redis compares the channel with **all** patterns, even if nobody listens to this channel.

So send small messages. An ID is often enough, and whoever wants to know more asks for it.

## internals: A table and a loop

This part is for people who like to read code. You don't need it for the questions.

Redis has a table: for each channel, the clients that listen. `pubsubPublishMessageInternal()` looks up the channel and adds the message to the output buffer of each client. Then it goes through all patterns, one after the other. A client that is in both gets two copies.

With the old protocol RESP2, a listening client can do almost nothing else on this connection. With RESP3 it can.

## check: Check yourself

:::quiz
? PUBLISH answers 0. Where is the message?
- [ ] It waits until somebody listens
- [x] It's gone
- [ ] It's in the append-only file
> Pub/Sub keeps nothing. 0 means that nobody was listening.
? You want ten workers to share a list of jobs. Is a channel with ten listeners good for that?
- [ ] Yes, each job goes to one of them
- [x] No, each of the ten gets every job
- [ ] Yes, if they use a pattern
> Pub/Sub gives a copy to everybody. Lists and groups give each job to one worker.
? A listener has hung for two minutes, and big messages keep coming. What does Redis do?
- [ ] It makes the senders wait
- [x] It keeps the messages for a while, and then closes the connection
- [ ] It throws away the oldest messages and keeps the connection
> The limit is 32 MB, or 8 MB for more than 60 seconds. The senders don't notice anything.
:::

## challenge: Announcement or logbook?

:::challenge pubsub-or-stream

## next: Keep them, and share them

What if the messages stayed, and several workers could share them? That's a stream with a group.

## refs
- src: pubsub.c pubsubPublishMessageInternal | Gives a message to all listeners
- src: networking.c checkClientOutputBufferLimits | Closes slow clients
- src: redis.conf client-output-buffer-limit | The limits
- doc: https://redis.io/docs/latest/develop/pubsub/ | Pub/Sub
- doc: https://redis.io/docs/latest/commands/publish/ | PUBLISH
