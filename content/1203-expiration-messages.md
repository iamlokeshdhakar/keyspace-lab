---
title: A message when a key expires
minutes: 12
summary: Redis can send a message when a key changes or expires. These messages are called keyspace notifications, and they are turned off at first. The message comes when Redis deletes the key, and that can be minutes after its time is over. So don't use it as an alarm clock. A sorted set is a better one.
versions: The letters in this lesson are the same in Redis 7 and 8. Newer versions have some more letters, for example for changed fields of a hash.
objectives:
- Turn on messages about expired keys
- Explain why such a message can be late or get lost
- Build an alarm clock that doesn't forget anything
concepts:
- Keyspace notification
- Pub/Sub
- Channel
- Sorted set
- Timestamp
- Active expiration
---
## problem: Auctions that end too late

A website for auctions has a clever idea. Each auction is a key with a [[TTL]]. When the key expires, Redis sends a message, and a program ends the auction.

It works well in the test. But with many visitors, some auctions end five minutes too late. And after the program was restarted one evening, three auctions never ended at all.

## concept: Redis tells you what happens to your keys

Such messages are called [[keyspace notifications|keyspace notification]]. They are off at first, because they cost a little time. You choose with letters what you want to hear about:

```redis
CONFIG SET notify-keyspace-events Ex
SUBSCRIBE __keyevent@0__:expired
```

- `Ex` is made of two letters. `E` says how you want to listen, and `x` stands for "expired".
- `SUBSCRIBE` listens to a [[channel]]. The `0` is the number of the database, and `expired` is the kind of event.

When the key `auction:7` expires, the program gets the message `auction:7`.

There are two ways to listen. You can use one of them or both:

| Letter | The channel is named after | Example | The message is |
|---|---|---|---|
| `E` | the event | `__keyevent@0__:expired` | the name of the key |
| `K` | the key | `__keyspace@0__:auction:7` | the name of the event |

And these letters choose the events:

| Letter | You hear about |
|---|---|
| `x` | Keys whose time is over |
| `e` | Keys that were deleted to make room ([[eviction]]) |
| `g` | General commands such as `DEL`, `EXPIRE` and `RENAME` |
| `$` `l` `h` `s` `z` | Changes to texts, lists, hashes, sets and sorted sets |
| `A` | Almost everything |

You need at least one letter from the first table and one from the second. With only `x` or only `E`, no message comes.

(The simulated terminal on this site can't do this. Try it on a real server.)

## visual: How late is the message?

The last lesson showed that Redis deletes an expired key when somebody asks for it, or when the cleaning finds it. **The message comes when Redis deletes the key**, and not when its time is over.

:::lab expiration message

1. How late is the message if 1,000 other keys have a TTL?
2. Now choose 100,000 other keys.
3. Then choose "After 60 seconds": somebody opens the page of the auction one minute after its end. What changes?

:::reveal What you should see
1. A few seconds: 3 on average, and 5 in the worst case.
2. About 4 minutes on average, and 8 minutes in the worst case. The cleaning checks about 200 keys in a second, and it has to come past this key.
3. The message is never later than 60 seconds, because the read makes Redis delete the key.
:::

:::note source
We measured this on a real server, with 4,000 other keys. The average was 9 seconds, and the longest wait was 16. The lab would say 10 and 20.
:::

## concept: The message can get lost

Redis sends each message only once, with [[Pub/Sub]]. It is like an announcement at a station. If you are not there at this moment, you never hear it, and nobody repeats it.

So the program from the beginning missed three messages while it was restarted. The auctions were over, but nobody told the program.

**Use these messages only as a hint.** They are good for things that may be late or missing now and then. An example is a page that shows how many visitors are online.

## example: A better alarm clock

Use a [[sorted set]]. The score is the moment when something should happen, as a [[timestamp]]:

```redis
ZADD jobs 1700000100 auction:7
ZADD jobs 1700000160 auction:8
```

Now a program asks every second: "Which jobs should be done by now?" At the time 1700000120 it sends this:

```redis
ZRANGE jobs -inf 1700000120 BYSCORE LIMIT 0 10
ZREM jobs auction:7
```

- `ZRANGE ... BYSCORE` reads the members with a score from `-inf` (the lowest) to the time now. `LIMIT 0 10` means: at most 10. The answer is `auction:7`.
- `ZREM` removes the job from the list. If two programs try this at the same time, only one of them gets the answer `(integer) 1`. That one does the job.

If the program is stopped for a minute, nothing is lost. The jobs are still in the list.

## application: Which one do you need?

| What you want | Use |
|---|---|
| Something must happen at a certain time | A sorted set with times as scores |
| A hint that a key is gone, and it may be late | The message `expired` |
| Every change, and none may get lost | A [stream](/learn/streams-basics), into which your program writes itself |

## internals: Where this is in the source code

This part is for people who like to read code. You don't need it for the questions.

- `deleteExpiredKeyAndPropagate()` in `db.c` deletes the key and then calls `notifyKeyspaceEvent()` with the event `expired`.
- `keyspaceEventsStringToFlags()` in `notify.c` reads the letters.
- With `A`, some events are left out, for example a read that finds no key (`m`) and a new key (`n`). You have to add these letters yourself.
- Fields of a hash and members of a set have messages of their own: `hexpired` and `sexpired`.

## check: Check yourself

:::quiz
? When does Redis send the message that a key has expired?
- [ ] Exactly when the TTL reaches 0
- [x] When Redis deletes the key, and that can be later
- [ ] Every time somebody reads the key
> If nobody asks for the key, the message waits until the cleaning finds the key.
? A program was not connected when the message came. What happens to the message?
- [ ] Redis keeps it until the program is back
- [x] It is lost
- [ ] Redis sends it again after a minute
> Pub/Sub sends each message once, to everybody who is listening at this moment.
? You set `notify-keyspace-events` to `x`. Which messages do you get?
- [ ] All messages about expired keys
- [ ] All messages
- [x] None. You also need K or E
> K or E says how you want to listen. Without one of them, Redis sends nothing.
:::

## challenge: Hint or alarm clock?

:::challenge hint-or-clock

## next: Many keys and many servers

So far there was one server, and we looked at one key at a time. The next lesson shows what happens with copies on other servers, and with 100,000 keys that expire together.

## refs
- src: notify.c notifyKeyspaceEvent | Sends the messages
- src: notify.c keyspaceEventsStringToFlags | What each letter means
- src: db.c deleteExpiredKeyAndPropagate | Deletes the key and sends the message
- doc: https://redis.io/docs/latest/develop/pubsub/keyspace-notifications/ | Messages about keys, and when they are sent
- doc: https://redis.io/docs/latest/commands/zrange/ | ZRANGE with BYSCORE
