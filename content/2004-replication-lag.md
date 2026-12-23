---
title: Read from replicas, and live with the lag
minutes: 10
summary: A replica is always a little behind its primary. Usually that is less than a millisecond, but it can be seconds. Somebody who has just changed something may then see the old value. Read from the primary after a change, and use replicas for everything that may be a moment old.
versions: The same in every version.
objectives:
- Explain where the lag comes from
- Notice how far a replica is behind
- Decide which reads may go to a replica
concepts:
- Replication lag
- Replica
- Asynchronous
- Offset
- Round trip
---
## problem: "My new name is gone!"

A user changes their name from Ana to Anna and presses "Save". The page loads again and shows: Ana.

The user tries again. Now it says Anna. What happened?

The change went to the primary. But the page read the name from a replica, a millisecond too early.

## concept: The lag

The primary answers its client at once and sends the change to the replicas afterwards. So there is a short time in which the primary has the new value and the replica still has the old one. This is the [[replication lag]].

Think of a train station with a big screen in the hall and small ones on the platforms. The big one changes first. Whoever looks at a platform in this second still reads the old track.

| What makes the lag longer | Why |
|---|---|
| A long way between the servers | Every change has to travel |
| A full network | The changes stand in line |
| A slow command on the replica | It has only one main thread, too. While it answers `KEYS`, it copies nothing |
| A slow command from the primary | The replica has to run it as well |
| Many changes at once, for example an import | More arrive than the replica can process |

## visual: Read too early

A change needs 50 ms to the replica. On a real network in one building it is much less.

:::lab replication lag

1. Press "Change the name", and at once "Read from the replica".
2. Press "10 ms later" five times, and read from the replica again.
3. Press "Change the name" and then "Read from the primary".
4. Press "Change it and WAIT", and then "Read from the replica".

:::reveal What you should see
1. "Ana 1". That is the old name.
2. After 50 ms the replica has the new name.
3. The primary always has the newest value.
4. The new name, too. But the change took 100 ms instead of nothing, because the client waited until the replica said "I have it".
:::

## example: How far behind is it?

`INFO replication` on the primary shows it:

```text
master_repl_offset:9000
slave0:ip=10.0.0.2,port=6379,state=online,offset=8700,lag=0
```

The replica has received 8,700 of 9,000 bytes. So it is 300 bytes behind. Is that much? It depends on how many bytes come in a second:

```text
300 bytes behind / 1,000,000 bytes in a second = 0.0003 seconds
```

:::note trap
`lag=0` looks like "nothing is missing". But it only says that the replica reported less than a second ago. Always compare the two offsets.
:::

Two more signs on the replica itself:

- `master_link_status:down` means that the connection is broken. The replica goes on answering, with data that gets older and older.
- `master_last_io_seconds_ago` should be below 10, because the primary sends a sign of life every 10 seconds.

## application: What may a replica answer?

| Read | From where? | Why |
|---|---|---|
| Product pages, search, rankings | Replica | A moment more or less doesn't matter |
| Reports over a lot of data | Replica | It keeps heavy commands away from the primary |
| The page right after "Save" | Primary | People want to see their own change |
| Money, stock, "is this seat free?" | Primary | An old answer costs money |
| Locks | Primary | An old answer would let two in |

Three ways to show people their own change:

1. **Read from the primary for a few seconds.** After a change, set a mark in the session: "read from the primary until 14:03:10".
2. **Show what you know.** Your program has just sent the new name. It doesn't have to ask for it again.
3. **`WAIT` for the replica.** This works, but each change takes longer. And with several replicas, the one that you ask may not be the one that has confirmed.

## concept: When the replica loses its primary

If the connection breaks, a replica normally still answers with its old data. That is the setting `replica-serve-stale-data yes`. Often this is right: an old price is better than no page.

If old data is dangerous, set it to `no`. Then the replica answers with an error, and your program notices the problem.

And one more thing: a replica can also refuse work that would disturb the others. Give it more memory and the same settings as the primary, because one day it may take over.

## performance: Do replicas make reading faster?

A replica doesn't answer more quickly. But three servers can answer about three times as many reads as one. That helps when the primary has too many reads.

It doesn't help with one slow command: that is slow everywhere. And if you have many changes, each replica is busy with them, too. If a server spends 60% of its time on changes, only 40% is left for reads, on each replica again.

## internals: How the primary knows the offset

This part is for people who like to read code. You don't need it for the questions.

Once in a second, each replica sends `REPLCONF ACK` with its offset. `replicationSendAck()` in `replication.c` does this. `replconfCommand()` on the primary notes the number and the time.

So the offset that you see in `INFO` can be up to a second old. If the primary and the replica are busy, compare the numbers several times.

## check: Check yourself

:::quiz
? A user changes the delivery address and then sees the old one. What is the simplest solution?
- [ ] Add more replicas
- [x] Read from the primary right after a change
- [ ] Turn off replication
> The primary always has the newest value.
? INFO shows lag=0, but the offset of the replica is 40 MB lower. What is true?
- [ ] The replica has everything
- [ ] The replica is broken
- [x] The replica is 40 MB behind
> lag only says when it last reported. The difference of the offsets is what is missing.
? Somebody sends KEYS * to a replica with ten million keys. What happens to the lag?
- [x] It grows, because the replica copies nothing in the meantime
- [ ] Nothing, reads don't disturb the copying
- [ ] The primary has to wait
> A replica also has only one main thread.
:::

## challenge: Primary or replica?

:::challenge where-to-read

## next: The primary is gone

So far, the primary was always there. Now it breaks. Which changes are lost, and how do the others go on?

## refs
- src: replication.c replicationSendAck | The report once in a second
- src: replication.c replconfCommand | The primary notes the offset
- src: redis.conf replica-serve-stale-data | Answer without a primary, or not
- src: redis.conf repl-ping-replica-period | The sign of life
- doc: https://redis.io/docs/latest/operate/oss_and_stack/management/replication/ | Replication
- doc: https://redis.io/docs/latest/commands/info/ | INFO replication
