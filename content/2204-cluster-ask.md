---
title: "ASK: while a slot is moving"
minutes: 11
summary: Moving a slot key by key takes time, and during that time its keys are on two servers. The old server answers for the keys that it still has. For the others it answers ASK, which means "try the new server, but only this once". The client doesn't change its slot table until the move is finished.
versions: This older way works in every version. Since Redis 8.4, a slot can also move in one go. The last lesson of this module shows it.
objectives:
- Follow a slot while it moves from one server to another
- Say what a client has to do after ASK, and how that differs from MOVED
- Explain the error TRYAGAIN
concepts:
- Cluster
- Hash slot
- Redirect
- Slot table
- Hash tag
---
## problem: A slot that has to move while people use it

Slot 15627 is on server C, and it holds many keys. You have added a new server, so this slot has to go to server A.

Moving the keys takes time. For a while, some of them are already on A, and the others are still on C. The shop is open the whole time. How does a client find out where its key is?

## concept: A second kind of redirect

| Answer | What the server says | What the client does |
|---|---|---|
| `MOVED 15627 A` | "Slot 15627 belongs to A." | It corrects its table. From now on, it asks A |
| `ASK 15627 A` | "Slot 15627 is still mine, but it's moving. I don't have this key. Try A." | It asks A for this one command. It doesn't change its table |

**Think of a shop that is moving to a new address.** After the move, a sign at the old door says: "We have moved. Please always go to the new address." That is `MOVED`. During the move, somebody at the old shop says: "This one thing is already over there. For everything else, still come here first." That is `ASK`.

**Why two different answers?** Imagine a client that changes its table after `ASK`. It would send every request for this slot to A now. But most keys are still on C, and A doesn't own the slot yet. So A would send it back again and again.

## example: The conversation, line by line

This is from our test cluster. The key `{m}:1` has already gone to A, and `{m}:2` is still on C.

```text
Client to C:  GET {m}:2
C answers:    "v2"

Client to C:  GET {m}:1
C answers:    (error) ASK 15627 127.0.0.1:7401

Client to A:  ASKING
A answers:    OK
Client to A:  GET {m}:1
A answers:    "v1"
```

What is `ASKING`? A doesn't own the slot yet. Without this command, A answers `MOVED` and sends the client back to C. `ASKING` means: "I know that the slot isn't yours yet. C has sent me." It counts only for the next command.

And if one command needs both keys?

```text
Client to C:  MGET {m}:1 {m}:2
C answers:    (error) TRYAGAIN Multiple keys request during rehashing of slot
```

At this moment, no server has both. The client has to wait a little and try again.

## visual: Move a slot, one key at a time

The keys have the [[hash tag]] `{m}`, so all of them are in slot 15627.

:::lab cluster migrate

1. Press "Save it (SET)" three times. The lab changes the key by itself: `{m}:1`, `{m}:2`, `{m}:3`. All three are on server C.
2. At "Move slot 15627 to server", choose A. Press "Start the move", then "Move one key". The key `{m}:1` is on server A now.
3. Press the key `{m}:1` and read what the client and the servers said. Then press `{m}:2`. What is different?
4. The box "Key" shows `{m}:4`, which doesn't exist yet. Press "Save it (SET)". On which server is the new key?
5. Press "Move one key" until all keys are on A, then "Finish the move". Press `{m}:1` twice.

:::reveal What you should see
1. The key `{m}:4` is in the box now, ready for step 4.
2. Server C marks the slot as MIGRATING, and server A marks it as IMPORTING.
3. For `{m}:1` you see `ASK`, then `ASKING`, then the value. `{m}:2` is still on C, so C answers directly.
4. On A. C doesn't have this key, so it answers `ASK`. New keys are always created on the new server. So C only loses keys and never gets new ones, and the move comes to an end.
5. The first time you see `MOVED`, and the client corrects its table. The second time, the client asks A at once.
:::

## application: Move slots on a real cluster

You don't have to do this by hand. `redis-cli` moves as many slots as you want:

```bash
redis-cli --cluster reshard 10.0.0.1:6379     # asks how many, from where, to where
redis-cli --cluster rebalance 10.0.0.1:6379 --cluster-use-empty-masters
```

In our test, `rebalance` gave a new, empty server a quarter of all slots, with about 25,000 small keys in them. It took 4 seconds, and all servers were on one computer. With big values and a real network it takes much longer.

- **Do it in a quiet hour.** Every `ASK` is one more trip.
- **Look for [big keys](/learn/problem-big-keys) first.** A key moves in one piece, and meanwhile the old server does nothing else.
- **If it stops halfway,** the slot stays half moved. `redis-cli --cluster check` finds this, and `--cluster fix` repairs it.

## internals: Who decides what

This part is for people who like to read code. You don't need it for the questions.

The function `getNodeByQuery()` counts how many keys of the command are there.

**On the old server,** where the slot is MIGRATING: all there, so run it. None there, so `ASK`. Only some there, so `TRYAGAIN`.

**On the new server,** where the slot is IMPORTING: run it if the client has sent `ASKING`. Otherwise answer `MOVED` with the old server.

A key moves with the command `MIGRATE`. The old server sends it, waits for the answer, and deletes it. So a key is never missing: it's on one of the two servers at any time.

## check: Check yourself

:::quiz
? A client gets ASK 7000 B from server A. Next, it needs a different key from slot 7000. Which server does it ask first?
- [x] A, as before
- [ ] B
- [ ] Both at the same time
> ASK is only about this one command. The slot still belongs to A until the move is finished.
? What does the command ASKING do?
- [ ] It asks which server has the slot
- [x] It tells the new server: answer my next command, although the slot isn't yours yet
- [ ] It finishes the move
> Without it, the new server sends the client back to the old one.
? During a move, MGET gets the error TRYAGAIN. Why?
- [ ] The keys are in different slots
- [ ] The cluster is down
- [x] Some of the keys are on the old server, and some are on the new one
> No server can answer alone. A moment later, all keys are on one server again.
:::

## challenge: MOVED or ASK?

:::challenge moved-or-ask

## next: How do all servers hear about it?

When the move is finished, server B has to know it too, and it had nothing to do with it. So how does news travel in a cluster?

## refs
- src: cluster.c getNodeByQuery | Run the command, or answer MOVED, ASK or TRYAGAIN
- src: cluster.c migrateCommand | Sends keys to another server
- src: cluster_legacy.c clusterCommandSpecial | CLUSTER SETSLOT marks and finishes a move
- doc: https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/ | Moving slots, in detail
- doc: https://redis.io/docs/latest/commands/asking/ | ASKING
- doc: https://redis.io/docs/latest/commands/cluster-setslot/ | CLUSTER SETSLOT
