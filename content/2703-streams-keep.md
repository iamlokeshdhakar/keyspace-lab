---
title: How long do entries stay?
minutes: 9
summary: A stream grows until you shorten it. You can keep a number of entries, or a time, or delete an entry when every group is finished with it. If you cut off too much, a slow group loses entries that it has never seen. This lesson shows how to choose.
versions: XACKDEL and the word ACKED came with Redis 8.2. MINID came with 6.2.
objectives:
- Limit a stream by number or by time
- Calculate how much time a limit gives you
- Avoid losing entries that a group still needs
concepts:
- Stream
- Consumer group
- Pending entry
- Lag
---
## problem: 200 million old orders

Your workers do everything right: read, work, `XACK`. After half a year, the memory is full. In the stream are 200 million orders, and all of them were finished long ago.

You have learned that `XACK` deletes nothing. So who cleans up?

## concept: Three ways to clean up

Think of the recordings of a camera at a door. You can say: "Keep the last 1,000 recordings." Or: "Keep one week." Or: "Delete a recording when the police and the insurance have both seen it."

| Way | Command | What can happen |
|---|---|---|
| Keep a number | `XADD orders MAXLEN ~ 100000 * ...` | On a busy day, the number is reached sooner |
| Keep a time | `XTRIM orders MINID ~ 1797300000000` | On a busy day, it needs more memory |
| When everybody is finished | `XACKDEL orders billing ACKED IDS 1 1-0` | A group that nobody uses any more keeps everything |

`MINID` works because [an ID begins with the time](/learn/streams-basics). It removes everything that is older than this ID. The `~` lets Redis remove only whole blocks, and [that's much cheaper](/learn/streams-structure).

## example: How much time do you have?

You keep 100,000 entries. Now all workers stop, because of a mistake in the program. How long do you have before the first unread entry is lost?

```text
100,000 entries / 50 orders in a second = 2,000 seconds = 33 minutes
```

If this happens at night, 33 minutes aren't enough. For a whole weekend you need:

```text
50 in a second * 60 hours * 3,600 = 10,800,000 entries
```

So don't ask "How many entries?" Ask **"How long may my workers be away?"** and calculate the number from that.

## visual: Cut off too much

:::lab messaging keep

1. Let `ana` read one order, and then press "XTRIM MAXLEN 2". Read the log. Who still needed something?
2. Press "Work and XACK" on `ana`. What does she get?
3. Press "Reset". Let `ana` read, and press "XACKDEL ACKED" on her. Why does the entry stay?
4. Let `indexer` read, and press "XACKDEL ACKED" on it. What happens to the entry now?

:::reveal What you should see
1. Both groups. Entry 1-0 was still pending at Ana, and nobody in `billing` had seen 2-0. The group `search` hadn't read either of them.
2. Nothing that she can use. The number of the entry is still on her list, but its content is gone.
3. The group `search` hasn't had it yet.
4. It's deleted, because both groups are finished with it.
:::

On a real server it's the same: `XREADGROUP ... STREAMS orders 0` gives the ID, and an empty value in place of the fields.

## application: How to choose

1. **Can you load the data again from somewhere else?** Then a number with `MAXLEN ~` is enough. It's simple, and the memory has a limit.
2. **Must nothing get lost?** Take a limit that covers your longest break, and an alarm on the lag.
3. **Is each entry worthless when it's done?** Since Redis 8.2, `XACKDEL ... ACKED` removes it as soon as the last group is finished. You should also set a `MAXLEN` that is high enough, in case a group is forgotten.

**The alarm:** if the lag is more than half of the entries that you keep, somebody should look. Then half of the time is still left.

```text
limit 100,000   lag 52,000   -> look now
```

:::note trap
Since Redis 8.2, `XTRIM` and `XADD` also know the word `ACKED`: remove only what all groups have finished. But then the stream can grow over your limit. That's the price for losing nothing.
:::

## performance: What costs memory?

- **The entries.** [Small ones need little](/learn/streams-structure), often less than 100 bytes.
- **Pending entries.** Each one needs a record in the group, and `XTRIM` doesn't remove it. So a million forgotten `XACK` are a leak, even in a short stream.

A stream is one key, on one server. If that isn't enough, use several streams, for example one for each part of the customers.

## internals: Who still needs it?

This part is for people who like to read code. You don't need it for the questions.

`streamTrim()` removes blocks from the front. With `ACKED`, it asks `streamEntryIsReferenced()` about each entry: is it pending in some group, or is it newer than the bookmark of some group? If so, it stays.

With `KEEPREF`, the default, Redis doesn't look into the groups. So the records of pending entries stay there, without an entry.

## check: Check yourself

:::quiz
? A stream keeps 60,000 entries, and 100 come in each second. All workers stop. When is the first unread entry lost?
- [ ] After about one minute
- [x] After about 10 minutes
- [ ] Never, because it's still pending
> 60,000 / 100 = 600 seconds. MAXLEN doesn't ask whether somebody has read an entry.
? Ana has an entry that is pending. XTRIM removes it from the stream. What does she see?
- [ ] Nothing, it's also off her list
- [x] Its ID is still on her list, but the content is gone
- [ ] Redis refuses to trim
> The list belongs to the group, and the content belongs to the stream.
? You use XACKDEL with ACKED. But the stream grows and grows. What is a likely reason?
- [x] There is an old group that nobody uses any more
- [ ] The entries are too small
- [ ] ACKED works only after a restart
> For this group, no entry is ever finished. Delete it with XGROUP DESTROY.
:::

## challenge: Survive the weekend

:::challenge stream-weekend

## next: Somebody doesn't come back

An entry can wait forever for a worker who has crashed. Next you'll save it. And you'll see why some orders are paid twice.

## refs
- src: t_stream.c streamTrim | Shortens a stream
- src: t_stream.c streamEntryIsReferenced | Does a group still need it?
- doc: https://redis.io/docs/latest/commands/xtrim/ | XTRIM, MAXLEN and MINID
- doc: https://redis.io/docs/latest/commands/xackdel/ | XACKDEL
