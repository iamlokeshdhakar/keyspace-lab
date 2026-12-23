---
title: RESP3 and client-side caching
minutes: 13
summary: The fastest read is the one that never leaves your program. With CLIENT TRACKING, Redis remembers what a client has read and sends a message when it changes. The client then deletes its copy. RESP3 can carry these messages on the same connection as the answers.
versions: CLIENT TRACKING and RESP3 came with Redis 6.0.
objectives:
- Say what RESP3 can do that RESP2 can't
- Explain how Redis tells a client that its copy is out of date
- Avoid the two traps that leave an old copy behind
concepts:
- RESP2
- RESP3
- Client-side caching
- Cache
- Round trip
---
## problem: 200,000 times the same answer

A shop reads the same 30 keys for every page: names, prices, switches. They change a few times in an hour. Still the shop asks Redis 200,000 times in a second, and nearly every answer is the same as a second ago.

A copy in the program's own memory would be much faster. There would be no [[round trip]] at all. But how does the program notice that a price has changed?

## concept: Redis tells you when something changes

A newspaper on your table is out of date tomorrow, and you wouldn't know what changed. But if a friend calls you for every important change, you can keep it.

[[Client-side caching]] works this way:

1. The program sends `CLIENT TRACKING ON`.
2. It reads `user:1` and keeps a copy. Redis notes: this client has `user:1`.
3. Somebody else changes `user:1`.
4. Redis sends a message to the first program: "`user:1` is out of date".
5. The program deletes its copy. The next read asks Redis again.

The message only says **that** something changed, not the new value.

## concept: RESP2 and RESP3

How do the messages arrive? That depends on the [[protocol]], the language between client and server.

| | [[RESP2]] | [[RESP3]] |
|---|---|---|
| How you get it | Every connection starts with it | Send `HELLO 3` first |
| Kinds of answers | texts, numbers, errors and lists | also pairs of names and values, true and false, decimal numbers |
| Messages without a question | Only on a connection that listens to channels | On every connection |

In RESP2, a client gets exactly one answer for each command. There is no place for a message in between. So the messages need a second connection. RESP3 has a special kind of message for this, so one connection is enough.

This is what a RESP3 client receives:

```text
>2
$10
invalidate
*1
$6
user:1
```

The sign `>` says: this is not an answer, this is a message.

## visual: Copy, change, message

:::lab network tracking

1. Let app-1 read `user:1` twice. Where does the second answer come from?
2. Let app-2 change `user:1`, and look at the copies. Then let app-2 change it again.
3. Read all four keys. What happens to the first one?
4. Choose "with NOLOOP". Let app-1 read `user:1` and then change it. Then let app-2 change it.

:::reveal What you should see
1. From the program's own memory. Redis notices nothing of it.
2. A message comes, and the copy is gone. For the second change no message comes. Redis has forgotten the note after the first one.
3. The list of notes in this lab has room for three keys only. Redis says that the first one is out of date, although nobody changed it. This is safe, only a little slower.
4. app-1 keeps an old value and never hears about it. This is the first trap.
:::

## concept: The first trap, your own changes

Normally Redis sends the message also to the client that made the change. With `NOLOOP` it doesn't, because the client knows the new value already.

But Redis deletes the note all the same. If you keep the value that you wrote yourself as your copy, no message will come for the next change.

**The rule:** with `NOLOOP`, delete your copy when you write. Then the next read makes a new copy and a new note.

## concept: The second trap, two connections

With RESP2 the answers and the messages use two different connections. So they can overtake each other. Play it through in the lower part of the lab: choose "On two connections".

The program asks for `foo`. While the answer is on its way, somebody changes `foo`. The message arrives first, and there is nothing to delete yet. Then the old answer arrives, and the program keeps it.

**The rule:** before you ask, write a note into your own cache: "`foo` is on its way". A message deletes this note. Keep the answer only if the note is still there.

With RESP3 on one connection this can't happen. The answer and the message arrive in the order in which Redis sent them.

## performance: Three ways to save work

Redis needs memory for its notes. It keeps at most 1,000,000 keys in the list, and the setting is `tracking-table-max-keys`.

- **`OPTIN`:** Redis makes a note only for reads after `CLIENT CACHING YES`. You choose what is worth a copy.
- **`BCAST PREFIX user:`:** Redis makes no notes. It tells you about every change of a key that begins with `user:`, also about keys that you never read. This costs no memory, but more messages.
- **Without both:** Redis makes a note for every key that you read.

## application: Is it worth it?

- **Good for** values that are read very often and change rarely: settings, prices, names.
- **Bad for** counters and other values that change all the time. Each change costs a message, and the copy is never used.
- **If the connection breaks,** delete all copies. You may have missed messages.
- **Limit your own cache.** Give it a biggest size, and give each copy a longest age as a safety net.

Many libraries can do all this for you, for example redis-py, Jedis, node-redis and go-redis. Look for "client-side caching" in their documentation.

## internals: One list of notes for all clients

This part is for people who like to read code. You don't need it for the questions.

- `trackingRememberKeys()` in `tracking.c` notes the number of the client for each key that it read. The notes are kept in a [[radix tree]].
- `trackingInvalidateKey()` sends the message to all clients in the note, and then deletes it.
- `trackingLimitUsedSlots()` keeps the list below its limit. It picks some keys at random, and tells their clients that these keys are out of date.
- A key also counts as changed when it expires or when Redis deletes it to save memory.

The databases are not told apart: `user:1` in database 0 and in database 3 share one note.

## check: Check yourself

:::quiz
? What does the message from Redis contain?
- [ ] The new value
- [x] The name of the key that is out of date
- [ ] A list of all keys
> The client deletes its copy and asks again when it needs the value.
? A client has read foo. Then somebody changes foo twice. How many messages come?
- [x] One
- [ ] Two
- [ ] None
> After the first message, Redis forgets the note. The client gets a new note when it reads foo again.
? Why can a message overtake an answer with RESP2?
- [ ] RESP2 is slower
- [x] The two use different connections
- [ ] Redis sends messages before answers
> With RESP3 both can use one connection, and then they stay in order.
:::

## challenge: Which copies are safe?

:::challenge stale-copy

## next: One thread for everything

Connections, buffers and waiting clients: behind all of it is one main thread. The next module shows what happens when a single command keeps it busy for too long.

## refs
- src: tracking.c trackingRememberKeys | Notes who has read what
- src: tracking.c trackingInvalidateKey | Sends the message and forgets the note
- src: tracking.c trackingLimitUsedSlots | Keeps the list small
- src: redis.conf tracking-table-max-keys | The limit of the list
- doc: https://redis.io/docs/latest/develop/reference/client-side-caching/ | How client-side caching works
- doc: https://redis.io/docs/latest/commands/client-tracking/ | CLIENT TRACKING
- doc: https://redis.io/docs/latest/develop/reference/protocol-spec/ | RESP2 and RESP3
- doc: https://redis.io/docs/latest/commands/hello/ | HELLO
